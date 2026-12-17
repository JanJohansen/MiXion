// Starting and stopping by itself (DESIGN 14.6).

import { afterAll, expect, test } from "bun:test";
import { waitFor } from "@mixion/sdk/testing";
import { cleanUp, freePort, isGone, LONG, start, startOutside } from "./setup";

// Not after each test, since they run at the same time.
afterAll(cleanUp);

/** How many times something has been started. */
function countStarts(server: any): () => number {
  let starts = 0;
  server.port("events.line").subscribe(({ text }: { text: string }) => void (starts += Number(text === "reading qwen.gguf")));
  return () => starts;
}

test.concurrent.each(["--idle", "--idle --stats"])("starts when somebody asks a question, and stops when it has not been used: %s", async (options) => {
  const { server, port } = await start({ options, minuteMs: 600 });
  const prepare = server.port("calls.prepare");
  const starts = countStarts(server);
  await waitFor(server.port("ins.mode"), "auto");
  await server.port("ins.stopAfter").set(1);
  await Bun.sleep(300);
  await waitFor(server.port("outs.status"), "stopped");

  // Two that ask together get the same one.
  expect(await Promise.all([prepare(), prepare()])).toEqual([{ isReady: true }, { isReady: true }]);
  expect(await isGone(port)).toBe(false);
  expect(starts()).toBe(1);

  // Anybody who uses it keeps it running, also without MiXion.
  for (let i = 0; i < 8; i++) {
    await Bun.sleep(150);
    await fetch(`http://127.0.0.1:${port}/v1/chat/completions`);
  }
  await waitFor(server.port("outs.status"), "running");
  await waitFor(server.port("outs.status"), "stopped", LONG);
  await waitFor(server.port("outs.problem"), "");
  expect(await isGone(port)).toBe(true);
  expect(starts()).toBe(1);

  // Asked again, it comes back.
  expect(await prepare()).toEqual({ isReady: true });
  expect(starts()).toBe(2);
  await server.port("ins.stopAfter").set(0);
  await Bun.sleep(1200);
  await waitFor(server.port("outs.status"), "running");
}, 20_000);

test.concurrent("does not stop while it is answering, or when it should always run", async () => {
  const { server } = await start({ minuteMs: 200 }); // This one is always answering.
  await server.port("ins.stopAfter").set(1);
  await server.port("calls.prepare")();
  await Bun.sleep(800);
  await waitFor(server.port("outs.status"), "running");

  const { server: idle } = await start({ options: "--idle", minuteMs: 200 });
  const starts = countStarts(idle);
  await idle.port("ins.stopAfter").set(1);
  await idle.port("ins.mode").set("on");
  await waitFor(idle.port("outs.status"), "running", LONG);
  await Bun.sleep(800);
  await waitFor(idle.port("outs.status"), "running");
  // Now it may stop, but only after it has not been used for long enough.
  await idle.port("ins.mode").set("auto");
  await Bun.sleep(50);
  await waitFor(idle.port("outs.status"), "running");
  await waitFor(idle.port("outs.status"), "stopped", LONG);
  expect(starts()).toBe(1);
}, 20_000);

test.concurrent("a question does not start it when it has been turned off", async () => {
  const { server, port } = await start({ options: "--slow" });
  const prepare = server.port("calls.prepare");
  await server.port("ins.mode").set("off");
  await expect(prepare()).rejects.toThrow("Seppia has been turned off");
  expect(await isGone(port)).toBe(true);
  // Also while somebody waits for it.
  await server.port("ins.mode").set("auto");
  const waiting = prepare();
  await waitFor(server.port("outs.status"), "starting");
  await server.port("ins.mode").set("off");
  await expect(waiting).rejects.toThrow("Seppia has been turned off");
  await waitFor(server.port("outs.status"), "stopped", LONG);
  expect(await isGone(port)).toBe(true);
});

test.concurrent("tells when it is not ready yet, and why it cannot be", async () => {
  const { server } = await start({ options: "--slow", prepareMs: 100 });
  const prepare = server.port("calls.prepare");
  expect(await prepare()).toEqual({ isReady: false });
  let tries = 1;
  while (!(await prepare()).isReady) tries++;
  expect(tries).toBeGreaterThan(1);

  const { server: broken } = await start({ options: "--broken" });
  const starts = countStarts(broken);
  for (const time of [1, 2]) {
    await expect(broken.port("calls.prepare")()).rejects.toThrow("not enough memory");
    await Bun.sleep(200);
    // It is still shown, and it only tries again when somebody asks.
    await waitFor(broken.port("outs.status"), "failed");
    expect(starts()).toBe(time);
  }
}, 20_000);

test.concurrent("with auto, it does not replace one that somebody else has stopped", async () => {
  const port = freePort();
  const other = await startOutside(port);
  const { server, ask } = await start({ port });
  expect(await server.port("calls.prepare")()).toEqual({ isReady: true });
  expect((await ask()).pid).toBe(other.pid);
  other.kill();
  await waitFor(server.port("outs.status"), "stopped", LONG);
  await Bun.sleep(300);
  expect(await isGone(port)).toBe(true);
  expect(await server.port("calls.prepare")()).toEqual({ isReady: true });
});
