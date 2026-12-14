import { afterEach, expect, test } from "bun:test";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { argumentsFor, splitOptions } from "../command";
import { speedIn, startConnector } from "../connector";

const FAKE = [process.execPath, `${import.meta.dir}/fake.ts`];
const LONG = { withinMs: 8000 };

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
});

/** A port that nobody uses. */
function freePort(): number {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = server.port!;
  void server.stop(true);
  return port;
}

async function start({ port = freePort(), options = "", ...rest }: { port?: number; options?: string; [name: string]: unknown } = {}) {
  const hub = createHub({ uid: "plugin-seppia" });
  cleanUps.push(() => hub.close());
  const connector = await startConnector(hub, {
    model: "qwen.gguf",
    program: "seppia",
    context: 0,
    port,
    options,
    command: FAKE,
    log: () => {},
    pollMs: 50,
    retryMs: 50,
    ...rest,
  });
  cleanUps.push(() => connector.stop());
  const server: any = hub.object("plugin-seppia/server");
  const ask = () => fetch(`http://127.0.0.1:${port}/pid`).then((answer) => answer.json()) as Promise<any>;
  return { server, port, ask, connector };
}

/** Somebody else starts it. */
async function startOutside(port: number): Promise<Bun.Subprocess> {
  const child = Bun.spawn([...FAKE, "serve", "other.gguf", "--port", String(port)], { stdout: "ignore" });
  cleanUps.push(() => child.kill());
  while (!(await fetch(`http://127.0.0.1:${port}/pid`).catch(() => null))) await Bun.sleep(20);
  return child;
}

const isGone = (port: number) =>
  fetch(`http://127.0.0.1:${port}/health`).then(
    () => false,
    () => true,
  );

test("runs while its mode is on", async () => {
  const { server, port, ask } = await start();
  await waitFor(server.port("outs.status"), "stopped");
  await waitFor(server.port("outs.format"), "openai");
  expect(await isGone(port)).toBe(true);

  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.status"), "running", LONG);
  await waitFor(server.port("outs.url"), `http://127.0.0.1:${port}/v1`);
  await waitFor(server.port("outs.models"), { qwen: { name: "qwen", context: 256000, images: false } });
  await waitFor(server.port("outs.busy"), true);
  await waitFor(server.port("outs.waiting"), 2);
  await waitFor(server.port("outs.outside"), false);

  const { pid } = await ask();
  await server.port("calls.restart")();
  await waitFor(server.port("outs.status"), "running", LONG);
  expect((await ask()).pid).not.toBe(pid);

  await server.port("ins.mode").set("off");
  await waitFor(server.port("outs.status"), "stopped", LONG);
  await waitFor(server.port("outs.url"), "");
  expect(await isGone(port)).toBe(true);
});

test("tells how fast it is, and warns when the model is too large", async () => {
  const { server } = await start();
  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.speed"), 212.3, LONG);
  await waitFor(server.port("outs.warning"), "");
  await server.port("ins.mode").set("off");
  await waitFor(server.port("outs.speed"), 0, LONG);

  const { server: full } = await start({ options: "--full" });
  await full.port("ins.mode").set("on");
  await waitFor(full.port("outs.speed"), 1.5, LONG);
  expect(await full.port("outs.warning").get()).toContain("1.5 tokens per second, and the graphics card is full");
  await waitFor(full.port("outs.problem"), ""); // It does work.
  await full.port("ins.mode").set("off");
  await waitFor(full.port("outs.warning"), "", LONG);

  const gpu = { vram_used_bytes: 24e9, vram_total_bytes: 24e9 };
  const none = { speed: 0, warning: "" };
  for (const stats of [null, {}, { gpu, last_request: null }]) expect(speedIn(stats)).toEqual(none);
  // Too short to say anything, and slow for another reason.
  expect(speedIn({ gpu, last_request: { decode_tok_s: 2, generated_tokens: 3 } }).warning).toBe("");
  expect(speedIn({ gpu: { ...gpu, vram_used_bytes: 9e9 }, last_request: { decode_tok_s: 2, generated_tokens: 99 } }).warning).toBe("");
});

test("ends as it should when it is switched several times", async () => {
  const { server, port } = await start({ options: "--slow" });
  const mode = server.port("ins.mode");
  for (const value of ["on", "off", "on", "off", "on"]) {
    await mode.set(value);
    await Bun.sleep(60);
  }
  await waitFor(server.port("outs.status"), "running", LONG);
  await mode.set("off");
  await mode.set("on");
  await mode.set("off");
  await waitFor(server.port("outs.status"), "stopped", LONG);
  await Bun.sleep(700);
  await waitFor(server.port("outs.status"), "stopped");
  expect(await isGone(port)).toBe(true);
}, 20_000);

test("says why it does not start, and does not try for ever", async () => {
  const { server } = await start({ options: "--broken" });
  const lines: string[] = [];
  server.port("events.line").subscribe(({ text }: { text: string }) => lines.push(text));
  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.problem"), "Seppia stopped with code 3: error: not enough memory on the graphics card", LONG);
  await waitFor(server.port("outs.status"), "failed");
  await Bun.sleep(500);
  // Without the colours.
  expect(lines.filter((line) => line === "reading qwen.gguf")).toHaveLength(1);
  // Turned off, there is nothing wrong any more.
  await server.port("ins.mode").set("off");
  await waitFor(server.port("outs.status"), "stopped");
  await waitFor(server.port("outs.problem"), "");
});

test("uses one that somebody else has started, but does not stop it", async () => {
  const port = freePort();
  const other = await startOutside(port);
  const { server, ask, connector } = await start({ port });
  await waitFor(server.port("outs.status"), "running");
  await waitFor(server.port("outs.outside"), true);
  await waitFor(server.port("outs.problem"), "");
  await server.port("ins.mode").set("off");
  await waitFor(server.port("outs.problem"), "It was started outside MiXion, so it must be stopped there");

  // It is what was asked for, and a second one would not fit on the graphics card.
  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.problem"), "");
  expect((await ask()).pid).toBe(other.pid);
  await expect(server.port("calls.restart")()).rejects.toThrow("outside MiXion");

  // When it is gone, ours takes over.
  other.kill();
  await other.exited;
  await waitFor(server.port("outs.outside"), false, LONG);
  await waitFor(server.port("outs.status"), "running", LONG);
  expect((await ask()).pid).not.toBe(other.pid);
  await connector.stop();
  expect(await isGone(port)).toBe(true);
});

/** How many times something has been started. */
function countStarts(server: any): () => number {
  let starts = 0;
  server.port("events.line").subscribe(({ text }: { text: string }) => void (starts += Number(text === "reading qwen.gguf")));
  return () => starts;
}

test.each(["--idle", "--idle --stats"])("starts when somebody asks a question, and stops when it has not been used: %s", async (options) => {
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

test("does not stop while it is answering, or when it should always run", async () => {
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

test("a question does not start it when it has been turned off", async () => {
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

test("tells when it is not ready yet, and why it cannot be", async () => {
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

test("with auto, it does not replace one that somebody else has stopped", async () => {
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

test("does not take a port from another program", async () => {
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("hello") });
  cleanUps.push(() => other.stop(true));
  const { server } = await start({ port: other.port });
  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.problem"), `Port ${other.port} is used by another program`);
});

test("says what is missing", async () => {
  const { server } = await start({ command: undefined, program: "no-such-program" });
  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.problem"), "The program no-such-program was not found");
  const { server: second } = await start({ command: undefined, program: process.execPath, model: "no-such.gguf" });
  await second.port("ins.mode").set("on");
  await waitFor(second.port("outs.problem"), "The model no-such.gguf was not found");
});

test("Seppia ends when the connector is killed, and does not get its key", async () => {
  const port = freePort();
  const script = `
    import { createHub } from "@mixion/sdk";
    import { startConnector } from "${import.meta.dir.replaceAll("\\", "/")}/../connector";
    const hub = createHub({ uid: "plugin-seppia" });
    await startConnector(hub, { model: "qwen.gguf", program: "seppia", context: 0, port: ${port}, options: "",
      command: ${JSON.stringify(FAKE)}, pollMs: 50 });
    await hub.object("plugin-seppia/server").port("ins.mode").set("on");
    setInterval(() => {}, 1000);`;
  const connector = Bun.spawn([process.execPath, "-e", script], {
    cwd: `${import.meta.dir}/..`,
    env: { ...process.env, MIXION_KEY: "secret" },
    stdin: "ignore",
  });
  cleanUps.push(() => connector.kill());
  for (let tries = 0; tries < 200 && (await isGone(port)); tries++) await Bun.sleep(40);
  const { secret } = (await fetch(`http://127.0.0.1:${port}/pid`).then((answer) => answer.json())) as any;
  expect(secret).toBeNull();

  connector.kill("SIGKILL");
  await connector.exited;
  for (let tries = 0; tries < 100 && !(await isGone(port)); tries++) await Bun.sleep(40);
  expect(await isGone(port)).toBe(true);
}, 20_000);

test("makes the command from the settings", () => {
  const settings = { model: "D:/my models/qwen.gguf", context: 256000, port: 8003, options: "--drafter mtp" };
  expect(argumentsFor(settings)).toEqual(
    ["serve", "D:/my models/qwen.gguf", "--port", "8003", "--ctx", "256000", "--cors-origin", "off", "--no-banner"].concat(
      ["--drafter", "mtp"],
    ),
  );
  // The other options win.
  const others = argumentsFor({ ...settings, context: 0, options: "--ctx=auto --cors-origin *" });
  expect(others.filter((option) => option.startsWith("--c"))).toEqual(["--ctx=auto", "--cors-origin"]);
  expect(() => argumentsFor({ ...settings, options: "--port 1" })).toThrow("--port cannot be one of the other options");
  expect(splitOptions(`--a "b c" --d='e f'  g`)).toEqual(["--a", "b c", "--d=e f", "g"]);
  expect(splitOptions("  ")).toEqual([]);
});
