// Streams over the network, where they have a connection of their own (DESIGN 13.1).

import { afterAll, expect, test } from "bun:test";
import { writeFrame } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { startHub } from "../src";

const cleanUps: (() => unknown)[] = [];
// Not after each test, since they run at the same time.
afterAll(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
});

function start(port = 0) {
  const server = startHub({ port, isOpen: true });
  cleanUps.push(() => server.stop());
  return server;
}
function client(url: string, uid: string, warnings: string[] = []): Hub {
  const hub = createHub({ url, uid, onWarning: (text) => warnings.push(text) });
  cleanUps.push(() => hub.close());
  return hub;
}
async function until(condition: () => unknown, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}`);
    await Bun.sleep(2);
  }
}
const DEVICE = { name: "acme.Device", version: 1, outs: { sound: "audio", text: "text", on: "boolean" }, ins: { heard: "audio" } } as const;

/** A client that does only what a test tells it to, such as not reading. */
async function raw(url: string) {
  const messages: any[] = [];
  const frames: Uint8Array[] = [];
  const open = async () => {
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onmessage = ({ data }) => (typeof data === "string" ? messages.push(JSON.parse(data)) : frames.push(new Uint8Array(data)));
    cleanUps.push(() => socket.close());
    await new Promise((resolve) => (socket.onopen = resolve));
    return { socket, send: (message: object) => socket.send(JSON.stringify(message)), isClosed: () => socket.readyState === WebSocket.CLOSED };
  };
  return { messages, frames, open };
}

test.concurrent("streams arrive, with their moment and in order, also after the hub has restarted", async () => {
  const { url, port, stop } = start();
  const source = client(url, "source");
  const type = await source.defineType(DEVICE);
  const device = await source.share(type, { key: "a" });
  const heard: string[] = [];
  let lastSeq = 0;
  client(url, "user").object("source/a", type).outs.text.listen((text, { seq, time }) => {
    heard.push(`${text} ${seq - lastSeq} ${Math.abs(time - source.now()) < 5000}`);
    lastSeq = seq;
  });
  await until(() => device.outs.text.isActive);
  await Bun.sleep(50);
  for (const text of ["æ", "b", "c"]) device.outs.text.write(text);
  await until(() => heard.length === 3);
  expect(heard).toEqual(["æ 1 true", "b 1 true", "c 1 true"]);
  await stop();
  await until(() => !device.outs.text.isActive);
  start(port);
  await until(() => device.outs.text.isActive);
  await Bun.sleep(50);
  device.outs.text.write("d");
  await until(() => heard.length === 4);
  expect(heard[3]).toBe("d 1 true");
});

test.concurrent("a receiver that is too slow loses sound, and keeps its connection", async () => {
  const { url } = start();
  const source = client(url, "source");
  const type = await source.defineType(DEVICE);
  const device = await source.share(type, { key: "a" });
  // In a process of its own, which can be stopped from reading.
  const code = `
    import { createHub } from "@mixion/sdk";
    const hub = createHub({ url: "${url}", uid: "slow" });
    let count = 0, last = 0, holes = 0;
    hub.object("source/a").outs.sound.listen((_, { seq }) => {
      if (last && seq !== last + 1) holes++;
      last = seq;
      if (++count === 5) Bun.sleepSync(1500);
    });
    hub.object("source/a").outs.on.subscribe((on) => on && console.log(JSON.stringify({ holes, last, status: hub.status })));
  `;
  const slow = Bun.spawn(["bun", "-e", code], { cwd: import.meta.dir, stdout: "pipe", stderr: "inherit" });
  cleanUps.push(() => slow.kill());
  let fast = 0;
  client(url, "fast").object("source/a", type).outs.sound.listen(() => fast++);
  await until(() => device.outs.sound.isActive);
  await Bun.sleep(700);
  const piece = { sampleRate: 48_000, channels: 2, samples: new Int16Array(100_000) };
  let sent = 0;
  for (const end = Date.now() + 2500; Date.now() < end; sent++) {
    device.outs.sound.write(piece);
    await Bun.sleep(5);
  }
  await Bun.sleep(300);
  device.outs.sound.write(piece);
  await Bun.sleep(300);
  device.outs.on.set(true);
  const { value } = await slow.stdout.getReader().read();
  const { holes, last, status } = JSON.parse(new TextDecoder().decode(value));
  expect(holes).toBeGreaterThan(0);
  expect(last).toBe(sent + 1);
  expect(status).toBe("online");
  expect(fast).toBe(sent + 1);
}, 20_000);

test.concurrent("a receiver that is too slow for a text is told so, and everything else goes on", async () => {
  const { url } = start();
  const source = client(url, "source");
  const type = await source.defineType(DEVICE);
  const device = await source.share(type, { key: "a" });
  const code = `
    import { createHub } from "@mixion/sdk";
    const hub = createHub({ url: "${url}", uid: "slow" });
    hub.object("source/a").outs.text.listen(() => {}, { onOpen: () => setTimeout(() => Bun.sleepSync(2500), 300), onClose: (code) => console.log(code, hub.status) });
  `;
  const slow = Bun.spawn(["bun", "-e", code], { cwd: import.meta.dir, stdout: "pipe", stderr: "inherit" });
  cleanUps.push(() => slow.kill());
  await until(() => device.outs.text.isActive);
  await Bun.sleep(600);
  const text = "x".repeat(500_000);
  for (let i = 0; i < 100 && device.outs.text.isActive; i++) {
    device.outs.text.write(text);
    await Bun.sleep(5);
  }
  const { value } = await slow.stdout.getReader().read();
  expect(new TextDecoder().decode(value).trim()).toBe("too_slow online");
  await until(() => !device.outs.text.isActive);
}, 20_000);

test.concurrent("the second connection needs a ticket, which can be used once", async () => {
  const { url } = start();
  const { open, messages } = await raw(url);
  const control = await open();
  const stranger = await open();
  stranger.send({ op: "streams", ticket: "guess" });
  await until(stranger.isClosed);
  const early = await open();
  early.send({ op: "streams", id: 1 });
  await until(early.isClosed);

  control.send({ op: "hello", protocol: 2, uid: "x" });
  control.send({ op: "streams", id: 1 });
  await until(() => messages.some(({ ticket }) => ticket));
  const { ticket } = messages.find(({ ticket }) => ticket);
  const streams = await open();
  streams.send({ op: "streams", ticket });
  await until(() => messages.some(({ op }) => op === "streams"));
  const second = await open();
  second.send({ op: "streams", ticket });
  await until(second.isClosed);
  control.socket.close();
  await until(streams.isClosed);
});

test.concurrent("frames of others, and those that are wrong, are refused", async () => {
  const { url } = start();
  const warnings: string[] = [];
  const source = client(url, "source", warnings);
  const type = await source.defineType(DEVICE);
  const device = await source.share(type, { key: "a" });
  const heard: string[] = [];
  client(url, "user").object("source/a", type).outs.text.listen((text) => heard.push(text));
  await until(() => device.outs.text.isActive);

  const { open, messages } = await raw(url);
  const control = await open();
  control.send({ op: "hello", protocol: 2, uid: "x" });
  control.send({ op: "streams", id: 1 });
  await until(() => messages.some(({ ticket }) => ticket));
  const streams = await open();
  streams.send({ op: "streams", ticket: messages.find(({ ticket }) => ticket).ticket });
  await until(() => messages.some(({ op }) => op === "streams"));
  const frame = (channel: number) => writeFrame({ channel, seq: 1, time: 1, start: false, end: false }, new TextEncoder().encode("evil"));
  for (let channel = 0; channel < 5; channel++) streams.socket.send(frame(channel) as Uint8Array<ArrayBuffer>);
  streams.socket.send(new Uint8Array(3));
  streams.socket.send("not JSON");
  streams.send({ op: "opened", sub: 1 });
  streams.send({ op: "share" });
  await until(() => messages.filter(({ op }) => op === "error").length === 3);
  await Bun.sleep(50);
  device.outs.text.write("good");
  await until(() => heard.length === 1);
  expect(heard).toEqual(["good"]);
});
