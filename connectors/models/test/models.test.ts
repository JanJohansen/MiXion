import { afterEach, expect, test } from "bun:test";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { startConnector, type ServerSettings } from "../connector";
import detect from "../detect";
import { startGateway } from "../gateway";
import { baseOf, isOnThisMachine, onlyThese, readModels } from "../servers";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

type Answers = Record<string, unknown>;
/** A pretend server. An answer is JSON, a number for a failure, or a function. */
function serve(answers: Answers, port = 0) {
  const requests: { path: string; key: string | null; body: string }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const body = await request.text();
      requests.push({ path, key: request.headers.get("authorization"), body });
      const answer = answers[path];
      if (typeof answer === "function") return answer(request, body);
      if (typeof answer === "number" || answer === undefined) return new Response("no", { status: (answer as number) ?? 404 });
      return Response.json(answer);
    },
  });
  cleanUps.push(() => server.stop(true));
  return { address: `http://127.0.0.1:${server.port}`, port: server.port!, requests, stop: () => server.stop(true) };
}
const list = (...ids: string[]) => ({ data: ids.map((id) => ({ id })) });

async function start(servers: Record<string, ServerSettings>) {
  const hub = createHub({ uid: "plugin-models" });
  cleanUps.push(() => hub.close());
  const connector = await startConnector(hub, servers, { nearMs: 50 });
  cleanUps.push(() => connector.stop());
  return (id: string): any => hub.object(`plugin-models/${id}`);
}

test("addresses can be written in several ways", () => {
  expect(baseOf("http://127.0.0.1:1234")).toBe("http://127.0.0.1:1234/v1");
  expect(baseOf(" http://house:1234/v1/ ")).toBe("http://house:1234/v1");
  expect(baseOf("https://openrouter.ai/api/v1")).toBe("https://openrouter.ai/api/v1");
  expect(baseOf("https://example.com/v1beta")).toBe("https://example.com/v1beta");
  expect(() => baseOf("ftp://house")).toThrow("http");
  expect(() => baseOf("http://me:secret@house")).toThrow("key");
  expect(() => baseOf("house")).toThrow();
  for (const near of ["http://localhost:1/v1", "http://127.0.0.1/v1", "http://[::1]:1/v1"]) expect(isOnThisMachine(near)).toBeTrue();
  for (const far of ["http://127.evil.com/v1", "http://192.168.1.4/v1"]) expect(isOnThisMachine(far)).toBeFalse();
});

test("LM Studio and Ollama tell more about their models", async () => {
  const studio = serve({
    "/v1/models": list("big", "eyes", "helper", "search"),
    "/api/v0/models": {
      data: [
        { id: "big", type: "llm", max_context_length: 9000, loaded_context_length: 4000 },
        { id: "eyes", type: "vlm", max_context_length: 8000 },
        { id: "helper", type: "llm", arch: "dflash", max_context_length: 8000 },
        { id: "search", type: "embeddings" },
      ],
    },
    "/api/v1/models": {
      models: [
        { key: "big", capabilities: { reasoning: { allowed_options: ["on", "high", "low", "off"], default: "on" } } },
        { key: "eyes", capabilities: { reasoning: { allowed_options: ["on"], default: "on" } } },
      ],
    },
  });
  expect(await readModels(`${studio.address}/v1`, "")).toEqual({
    big: { name: "big", context: 4000, images: false, thinking: ["off", "low", "high"] },
    eyes: { name: "eyes", context: 0, images: true, thinking: [] }, // Not loaded, so nobody knows.
  });

  const can: Record<string, string[]> = { "see:1b": ["completion", "vision", "thinking"], "new:1b": ["completion", "thinking"], "search:1b": ["embedding"] };
  const ollama = serve({
    "/v1/models": list(...Object.keys(can)),
    "/api/tags": { models: Object.keys(can).map((name) => ({ name, digest: `digest of ${name}` })) },
    "/api/show": (_: Request, body: string) => {
      const { model } = JSON.parse(body);
      return Response.json({ capabilities: can[model], ...(model === "new:1b" && { thinking: { values: [false, "max", "low"], default: "low" } }) });
    },
  });
  for (let i = 0; i < 2; i++) {
    expect(await readModels(`${ollama.address}/v1`, "")).toEqual({
      "see:1b": { name: "see:1b", context: 0, images: true, thinking: ["off", "on"] },
      "new:1b": { name: "new:1b", context: 0, images: false, thinking: ["off", "low", "max"] },
    });
  }
  expect(ollama.requests.filter(({ path }) => path === "/api/show")).toHaveLength(3); // Only asked once for each.
});

test("a list like that of OpenRouter is read, and some can be chosen", async () => {
  const modalities = (reads: string[], writes: string[]) => ({ input_modalities: reads, output_modalities: writes });
  const { address } = serve({
    "/v1/models": {
      data: [
        { id: "lab/one", name: "Lab: One", context_length: 5000, architecture: modalities(["text", "image"], ["text"]), reasoning: { mandatory: false, supported_efforts: ["xhigh", "low", "none"] } },
        { id: "lab/must", reasoning: { mandatory: true, supported_efforts: ["high", "low"] } },
        { id: "lab/simple", reasoning: { mandatory: false } },
        { id: "lab/always", reasoning: { mandatory: true } },
        { id: "lab/painter", name: "Painter", architecture: modalities(["text"], ["image"]) },
        { id: "other/two" },
        { name: "no id" },
      ],
    },
  });
  const models = await readModels(`${address}/v1`, "");
  expect(models).toEqual({
    "lab/one": { name: "Lab: One", context: 5000, images: true, thinking: ["off", "low", "xhigh"] },
    "lab/must": { name: "lab/must", context: 0, images: false, thinking: ["low", "high"] },
    "lab/simple": { name: "lab/simple", context: 0, images: false, thinking: ["off", "on"] },
    "lab/always": { name: "lab/always", context: 0, images: false, thinking: [] },
    "other/two": { name: "other/two", context: 0, images: false, thinking: [] },
  });
  expect(Object.keys(onlyThese(models, ["LAB:", " "]))).toEqual(["lab/one"]);
  expect(Object.keys(onlyThese(models, [""]))).toHaveLength(5);
});

test("a server is shared with its models, also when it starts later", async () => {
  const gone = serve({});
  gone.stop();
  const object = await start({
    box: { name: "Box", address: gone.address },
    wrong: { name: "Wrong", address: "box" },
  });
  const box = object("box");
  await waitFor(box.port("outs.error"), `Nothing answers at ${gone.address}. It may not be running`);
  await expect(box.port("calls.prepare")()).rejects.toThrow("Nothing answers");
  await expect(object("wrong").port("calls.prepare")()).rejects.toThrow("box is not an address");

  const server = serve({ "/v1/models": list("a") }, gone.port);
  await waitFor(box.port("outs.url"), `${gone.address}/v1`);
  await waitFor(box.port("outs.models"), { a: { name: "a", context: 0, images: false, thinking: [] } });
  await waitFor(box.port("outs.error"), "");
  await waitFor(box.port("outs.needsToken"), false);
  expect(await box.port("calls.prepare")()).toEqual({ isReady: true });
  await expect(box.port("calls.token")()).rejects.toThrow("no token");
  server.stop();
  await waitFor(box.port("outs.url"), "");
  await waitFor(box.port("outs.models"), {});
});

test("a key is never shown, and only this program uses it", async () => {
  const KEY = "a-long-secret-key";
  const server = serve({
    "/v1/models": (request: Request) =>
      request.headers.get("authorization") === `Bearer ${KEY}` ? Response.json(list("a")) : new Response("", { status: 401 }),
    "/v1/chat/completions": (_: Request, body: string) => new Response(`data: ${body}\n\n`, { headers: { "content-type": "text/event-stream" } }),
    "/v1/credits": {},
  });
  const object = await start({
    good: { name: "Good", address: server.address, key: KEY },
    bad: { name: "Bad", address: server.address, key: "wrong" },
    none: { name: "None", address: server.address },
  });
  await waitFor(object("bad").port("outs.error"), "It does not accept the key");
  await waitFor(object("none").port("outs.error"), "It needs a key");
  const good = object("good");
  await waitFor(good.port("outs.models"), { a: { name: "a", context: 0, images: false, thinking: [] } });
  await waitFor(good.port("outs.needsToken"), true);
  const url = await good.port("outs.url").get();
  expect(url).not.toContain(String(server.port));

  const { token } = await good.port("calls.token")();
  expect(token).not.toContain(KEY);
  const ask = (path: string, bearer: string) =>
    fetch(`${url}/${path}`, { method: "POST", body: "{}", headers: { authorization: `Bearer ${bearer}` } });
  const answer = await ask("chat/completions", token);
  expect(answer.headers.get("content-type")).toBe("text/event-stream");
  expect(await answer.text()).toBe("data: {}\n\n");
  /** The connector also asks for the models now and then, without a body, which can come in between. */
  const passedOn = () => server.requests.filter(({ body }) => body !== "");
  expect(passedOn().at(-1)).toEqual({ path: "/v1/chat/completions", key: `Bearer ${KEY}`, body: "{}" });

  const before = passedOn().length;
  expect((await ask("chat/completions", "guess")).status).toBe(401);
  expect((await ask("credits", token)).status).toBe(404);
  expect((await ask("chat/../credits", token)).status).toBe(404);
  expect((await ask("..%2fcredits", token)).status).toBe(404);
  expect(passedOn()).toHaveLength(before);
});

test("the gateway does not follow to other addresses, and its tokens end", async () => {
  const other = serve({ "/v1/moved": list("a") });
  const moved = serve({ "/v1/models": () => Response.redirect(`${other.address}/v1/moved`) });
  const gateway = startGateway(new Map([["x", { base: `${moved.address}/v1`, key: "secret" }]]), { tokenMs: 150 });
  cleanUps.push(gateway.stop);
  const ask = (token: string) => fetch(`${gateway.urlOf("x")}/models`, { headers: { authorization: `Bearer ${token}` } });
  const token = gateway.newToken();
  const answer = await ask(token);
  expect(answer.status).toBe(502);
  expect(await answer.text()).not.toContain("secret");
  // A connector in another test may ask for `/v1/models` at a port that was its own before.
  expect(other.requests.filter(({ path }) => path === "/v1/moved")).toEqual([]);
  await Bun.sleep(250);
  expect((await ask(token)).status).toBe(401);
});

test("stopping an answer also stops it at the model provider", async () => {
  let stopped = false;
  const server = serve({
    "/v1/chat/completions": (request: Request) => {
      request.signal.addEventListener("abort", () => (stopped = true));
      return new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode("data: 1\n\n")) }));
    },
  });
  const gateway = startGateway(new Map([["x", { base: `${server.address}/v1`, key: "secret" }]]));
  cleanUps.push(gateway.stop);
  const stop = new AbortController();
  const answer = await fetch(`${gateway.urlOf("x")}/chat/completions`, {
    method: "POST",
    body: "{}",
    headers: { authorization: `Bearer ${gateway.newToken()}` },
    signal: stop.signal,
  });
  await answer.body!.getReader().read();
  stop.abort();
  for (let i = 0; i < 100 && !stopped; i++) await Bun.sleep(20);
  expect(stopped).toBeTrue();
});

test("servers on this machine are found while they run", async () => {
  const running = serve({ "/v1/models": list("a", "b") });
  const gone = serve({});
  gone.stop();
  const { servers } = await detect({}, [
    { id: "lmstudio", name: "LM Studio", address: running.address },
    { id: "ollama", name: "Ollama", address: gone.address },
  ]);
  expect(servers.map(({ label, detail }) => [label, detail])).toEqual([
    ["LM Studio", "2 models"],
    ["OpenRouter", expect.any(String)],
  ]);
  expect(servers[0]!.value).toEqual({ lmstudio: { name: "LM Studio", address: running.address } });
  expect(servers[0]!.warning).toBeUndefined();
  expect(servers[1]!.warning).toContain("key");
});
