import { afterEach, expect, test } from "bun:test";
import { waitFor } from "@mixion/sdk/testing";
import { argumentsFor, splitOptions } from "../command";
import { speedIn } from "../connector";
import { cleanUp, cleanUps, FAKE, freePort, isGone, LONG, start, startOutside } from "./setup";

afterEach(cleanUp);

test("runs while its mode is on", async () => {
  const { server, port, ask } = await start();
  await waitFor(server.port("outs.status"), "stopped");
  await waitFor(server.port("outs.format"), "openai");
  expect(await isGone(port)).toBe(true);

  await server.port("ins.mode").set("on");
  await waitFor(server.port("outs.status"), "running", LONG);
  await waitFor(server.port("outs.url"), `http://127.0.0.1:${port}/v1`);
  await waitFor(server.port("outs.models"), { qwen: { name: "qwen", context: 256000, images: false, thinking: ["off", "low", "medium", "high", "xhigh"] } });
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
