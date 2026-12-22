// Streams (DESIGN 10), in one process.

import { afterEach, expect, test } from "bun:test";
import { type Broker, EVERYTHING, type Gate, NOTHING, type Permissions, type Session, type AudioFrame } from "@mixion/core";
import { cleanUp, connect, createBroker, errorCode, settle, until, warnings } from "./helpers";

afterEach(cleanUp);

const DEVICE = {
  name: "acme.Device",
  version: 1,
  ins: { heard: "audio", read: "text", on: "boolean" },
  outs: { audio: "audio", text: "text", log: { type: "records", items: { type: "struct", fields: { line: "string" } } }, level: "number" },
} as const;

const audioOf = (...samples: number[]): AudioFrame => ({ sampleRate: 24_000, channels: 1, samples: Int16Array.from(samples) });

async function setUp(broker: Broker = createBroker({ removeAfterMs: 5 })) {
  const source = connect(broker, "source");
  const type = await source.defineType(DEVICE);
  const device = await source.share(type, { key: "a" });
  const demand: string[] = [];
  for (const name of ["audio", "text", "log"] as const) {
    device.outs[name].onDemand(({ active }) => demand.push(`${name} ${active ? "on" : "off"}`));
  }
  const user = connect(broker, "user");
  const remote = user.object("source/a", type);
  return { broker, source, type, device, demand, user, remote };
}

test("a source runs from the first receiver to the last, and nothing is kept for those who come later", async () => {
  const { device, demand, remote, broker } = await setUp();
  const other = connect(broker, "other").object("source/a", await connect(broker, "o2").defineType(DEVICE));
  const heard: string[] = [];
  device.outs.text.write("nobody hears this");
  const stop = remote.outs.text.listen((text, { start, end }) => heard.push(`1 ${text}${start ? " (start)" : ""}${end ? " (end)" : ""}`));
  await until(() => demand.length === 1);
  device.outs.text.write("It is", { start: true });
  await settle();
  const stopOther = other.outs.text.listen((text) => heard.push(`2 ${text}`));
  await settle();
  device.outs.text.write(" warm", { end: true });
  await settle();
  expect(heard).toEqual(["1 It is (start)", "1  warm (end)", "2  warm"]);
  stop();
  await settle();
  expect(device.outs.text.isActive).toBe(true);
  stopOther();
  await until(() => !device.outs.text.isActive);
  expect(demand).toEqual(["text on", "text off"]);
});

test("a source can send at once when the first receiver comes", async () => {
  const { device, remote } = await setUp();
  device.outs.text.onDemand(({ active }) => active && device.outs.text.write("hello"));
  for await (const { data, seq, run } of remote.outs.text.open()) {
    expect([data, seq, typeof run]).toEqual(["hello", 1, "string"]);
    break;
  }
  await until(() => !device.outs.text.isActive);
});

test("records are checked, and audio arrives as it was", async () => {
  const { device, remote, user, source } = await setUp();
  const lines: unknown[] = [];
  remote.outs.log.listen((record, { seq }) => lines.push([record.line, seq]));
  const audio: number[] = [];
  // The same stream in two places of one program.
  remote.outs.audio.listen(({ sampleRate, samples }) => audio.push(sampleRate, ...samples));
  user.object("source/a").port("outs.audio").listen(({ samples }: AudioFrame) => audio.push(...samples));
  await until(() => device.outs.log.isActive && device.outs.audio.isActive);
  await settle();
  device.outs.log.write({ line: "a" });
  device.outs.log.write({ line: 5 as never });
  device.outs.log.write({ line: "b" });
  device.outs.audio.write(audioOf(1, -2));
  await until(() => lines.length === 2 && audio.length === 5);
  expect(lines).toEqual([["a", 1], ["b", 3]]);
  expect(audio.sort((a, b) => a - b)).toEqual([-2, -2, 1, 1, 24_000]);
  expect(warnings.splice(0).join()).toContain("source/a#outs.log sent a record that does not fit");
  expect(() => device.outs.text.write(5 as never)).not.toThrow(); // Nobody receives it.
  expect(source.status).toBe("online");
});

test("an input gives what it is linked to, and the source runs only while it is received", async () => {
  const { broker, type, device, demand, user } = await setUp();
  const speaker = await connect(broker, "speaker").share(type, { key: "b" });
  const second = await connect(broker, "second").share(type, { key: "c" });
  const link = await user.link(device.outs.audio, speaker.ins.heard);
  await settle();
  expect(demand).toEqual([]); // A link is not enough.

  const heard: string[] = [];
  const stop = speaker.ins.heard.listen(({ samples }) => heard.push(String(samples[0])), {
    onOpen: () => heard.push("open"),
    onClose: (code) => heard.push(code),
  });
  await until(() => heard.length === 1);
  device.outs.audio.write(audioOf(7));
  await until(() => heard.length === 2);
  await link.remove();
  await until(() => demand.length === 2);
  await user.link(second.outs.audio, speaker.ins.heard);
  await until(() => second.outs.audio.isActive);
  await settle();
  second.outs.audio.write(audioOf(8));
  await until(() => heard.length === 5);
  expect(heard).toEqual(["open", "7", "offline", "open", "8"]);
  stop();
  await until(() => !second.outs.audio.isActive);
  expect(await errorCode(user.link(device.outs.text, second.ins.heard))).toBe("link_mismatch");
  expect(await errorCode(user.link(device.outs.audio, speaker.ins.heard))).toBe("port_linked");
});

test("a stream goes on when the source or the receiver has been away", async () => {
  const { broker, source, device, user, remote, type } = await setUp();
  const heard: string[] = [];
  remote.outs.text.listen((text) => heard.push(text), { onOpen: () => heard.push("open"), onClose: (code) => heard.push(code) });
  await until(() => heard.length === 1);
  source.disconnect();
  await until(() => heard.length === 3);
  device.outs.text.write("a");
  await until(() => heard.length === 4);
  user.disconnect();
  await until(() => heard.length === 6);
  device.outs.text.write("b");
  await until(() => heard.length === 7);
  expect(heard).toEqual(["open", "offline", "open", "a", "offline", "open", "b"]);

  // One that is not there yet.
  connect(broker, "early").object("later/x", type).outs.text.listen((text) => heard.push(text));
  await settle();
  const late = await connect(broker, "later").share(type, { key: "x" });
  await until(() => late.outs.text.isActive);
  await settle();
  late.outs.text.write("c");
  await until(() => heard.at(-1) === "c");
});

test("streams have no value, and values are no streams", async () => {
  const { user, remote } = await setUp();
  const unknown = user.object("source/a");
  expect(await errorCode(unknown.ins.heard!.set(1))).toBe("invalid_value");
  expect(await errorCode(unknown.port("outs.level").open().next())).toBe("invalid_value");
  expect(await errorCode(unknown.port("outs.nothing").open().next())).toBe("not_found");
  expect(await errorCode(remote.outs.text.history())).toBe("no_history");
  unknown.outs.audio!.subscribe(() => {});
  await until(() => warnings.length > 0);
  expect(warnings.splice(0).join()).toContain("outs.audio is a stream, which has no value");
});

test("pictures tell their format, and bytes arrive as they were", async () => {
  const broker = createBroker();
  const source = connect(broker, "source");
  const type = await source.defineType({ name: "acme.Door", version: 1, outs: { video: "video", file: "bytes" } });
  const { outs } = await source.share(type, { key: "a" });
  const remote = connect(broker, "user").object("source/a", type);
  const seen: unknown[] = [];
  remote.outs.video.listen(({ format, data }, { start }) => seen.push([format, [...data], start]));
  remote.outs.file.listen((data) => seen.push([...data]));
  await until(() => outs.video.isActive && outs.file.isActive);
  await settle();
  // A JPEG does not need the ones before, and nobody has to remember to say so.
  outs.video.write({ format: "jpeg", data: Uint8Array.of(255, 216) });
  outs.file.write(Uint8Array.of(1, 2));
  await until(() => seen.length === 2);
  expect(seen).toEqual([["jpeg", [255, 216], true], [1, 2]]);
  expect(() => outs.video.write(Uint8Array.of(1) as never)).toThrow("needs a picture");
});

test("only those who may read receive a stream, and only its owner can send it", async () => {
  const may: Record<string, Permissions> = { user: { ...NOTHING, read: ["acme.Device"] } };
  const gate = {
    permissionsOf: ({ client }: { client: string }) => may[client] ?? EVERYTHING,
    enter: (session: Session) => session.admit({ client: session.uid }),
    leave: () => {},
    ask: () => "denied",
  } as unknown as Gate;
  const broker = createBroker({ gate });
  const { device, remote } = await setUp(broker);
  const heard: string[] = [];
  remote.outs.text.listen((text) => heard.push(text), { onClose: () => heard.push("closed") });
  await until(() => device.outs.text.isActive);
  await settle();
  device.outs.text.write("a");
  await until(() => heard.length === 1);
  may.user = NOTHING;
  broker.permissionsChanged("user");
  await until(() => heard.length === 2);
  await until(() => !device.outs.text.isActive);
  expect(heard).toEqual(["a", "closed"]);
  may.user = EVERYTHING;
  broker.permissionsChanged("user");
  await until(() => device.outs.text.isActive);
});
