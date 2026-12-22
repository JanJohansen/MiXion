import { afterEach, expect, test } from "bun:test";
import type { SessionEntry, Turn } from "@mixion/agent";
import { basic, eventsIn } from "../server/basic";

const servers: { stop(force: boolean): unknown }[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
});

/** A model provider that answers with these lines. */
function serve(answer: (request: any) => Response | Promise<Response>) {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (request) => answer(await request.json()) });
  servers.push(server);
  return `http://127.0.0.1:${server.port}/v1`;
}
const stream = (...events: unknown[]) =>
  new Response(events.map((event) => `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`).join(""));
const chunk = (delta: object, finish_reason: string | null = null) => ({ choices: [{ delta, finish_reason }] });

async function ask(url: string, { instructions = "", signal = new AbortController().signal, format = "openai" as const, rest = {} as Partial<Turn> } = {}) {
  const got = { text: "", thinking: "", usage: {} as { input?: number; output?: number; seconds?: number } };
  const definition = { name: "", model: { provider: "x" }, instructions, thinking: "" };
  const work = await basic.open({ agent: "", definition, entries: () => [], pictureOf: () => null });
  await work.run({
    id: "c",
    text: "And now?",
    pictures: [],
    pictureOf: () => null,
    thinking: "",
    entries: [
      { id: "a", turn: "a", time: 1, message: { text: "Hi" } },
      { id: "b", turn: "a", time: 2, answer: { text: "Hello", thinking: "a greeting" } },
      { id: "c", turn: "c", time: 3, message: { text: "And now?" } },
    ],
    model: { url, format, name: "small", context: 0, images: false, thinking: [], token: "" },
    isRetry: false,
    access: { ownTools: "off", folder: "", tools: [], skills: [] },
    allow: async () => {},
    request: async () => "",
    answer: {
      tool: () => ({ done: () => {}, failed: () => {} }),
      text: (text) => void (got.text += text),
      thinking: (text) => void (got.thinking += text),
      usage: (tokens) => void (got.usage = tokens),
      systemPrompt: () => {},
      summary: () => {},
      data: () => {},
    },
    saved: async () => {},
    signal,
    ...rest,
  });
  return got;
}

test("the entries are sent, and the answer comes in chunks", async () => {
  const requests: any[] = [];
  const url = serve((request) => {
    requests.push(request);
    return stream(
      chunk({ role: "assistant", content: "" }),
      chunk({ reasoning_content: "Let me " }),
      chunk({ reasoning: "think" }),
      chunk({ content: "Blå" }),
      chunk({ content: "bær" }, "stop"),
      { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
      "[DONE]",
    );
  });
  expect(await ask(url, { instructions: "Be kind" })).toEqual({
    text: "Blåbær",
    thinking: "Let me think",
    usage: { input: 7, output: 3, seconds: expect.any(Number) },
  });
  expect(requests[0]).toMatchObject({ model: "small", stream: true });
  expect(requests[0].messages).toEqual([
    { role: "system", content: "Be kind" },
    { role: "user", content: "Hi" },
    { role: "assistant", content: "Hello" }, // What it thought is not sent again.
    { role: "user", content: "And now?" },
  ]);
  await ask(url);
  expect(requests[1].messages[0].role).toBe("user");
});

test("pictures are sent to a model that can see, and the level of thinking only if one is chosen", async () => {
  const requests: any[] = [];
  const url = serve((request) => (requests.push(request), stream(chunk({ content: "A cat" }, "stop"), "[DONE]")));
  const entries: SessionEntry[] = [
    { id: "a", turn: "a", time: 1, message: { text: "What is this?", pictures: ["a.png", "gone.png"] } },
    { id: "b", turn: "a", time: 2, answer: { text: "A dog" } },
    { id: "c", turn: "c", time: 3, message: { text: "", pictures: ["b.png"] } },
  ];
  const pictureOf = (name: string) => (name === "gone.png" ? null : { type: "image/png", data: name });
  const about = { entries, pictureOf };
  const model = { url, format: "openai" as const, name: "small", context: 0, token: "", images: true, thinking: [] };
  await ask(url, { rest: { ...about, model, thinking: "off" } });
  const image = (name: string) => ({ type: "image_url", image_url: { url: `data:image/png;base64,${name}` } });
  expect(requests[0].messages).toEqual([
    { role: "user", content: [{ type: "text", text: "What is this?\n(1 of the pictures sent with this cannot be seen any more)" }, image("a.png")] },
    { role: "assistant", content: "A dog" },
    { role: "user", content: [image("b.png")] },
  ]);
  expect(requests[0].reasoning_effort).toBe("none");

  await ask(url, { rest: { ...about, model: { ...model, images: false }, thinking: "on" } });
  expect(JSON.stringify(requests[1].messages)).not.toContain("image_url");
  expect(requests[1].messages[2].content).toContain("cannot be seen");
  expect(requests[1].reasoning_effort).toBe("medium");
  await ask(url);
  expect(requests[2]).not.toHaveProperty("reasoning_effort");
});

test("what another harness type has done is sent as far as Basic understands it", async () => {
  const requests: any[] = [];
  const url = serve((request) => (requests.push(request), stream(chunk({ content: "ok" }, "stop"), "[DONE]")));
  const entries: SessionEntry[] = [
    { id: "s", turn: "a", time: 1, summary: { text: "It was about tea", firstKept: "a" } },
    { id: "a", turn: "a", time: 2, message: { text: "Light" } },
    { id: "t", turn: "a", time: 3, toolCall: { tool: "mixion_set", title: "Set the lamp", arguments: {} } },
    { id: "r", turn: "a", time: 4, toolResult: { toolCall: "t", text: "Done" } },
    { id: "b", turn: "a", time: 5, answer: { text: "It is on" } },
    { id: "c", turn: "c", time: 6, message: { text: "Thanks" } },
  ];
  await ask(url, { rest: { entries } });
  expect(requests[0].messages.map(({ content }: any) => content)).toEqual([expect.stringContaining("It was about tea"), "Light", "It is on", "Thanks"]);
});

test("the time that the model takes to write is measured, without the time before it begins", async () => {
  const url = serve(() => {
    const encode = (data: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`);
    return new Response(
      new ReadableStream({
        async start(controller) {
          controller.enqueue(encode(chunk({ role: "assistant", content: "" })));
          await Bun.sleep(1000);
          controller.enqueue(encode(chunk({ content: "a" })));
          await Bun.sleep(400);
          controller.enqueue(encode({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 2 } }));
          controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
          controller.close();
        },
      }),
    );
  });
  const { seconds } = (await ask(url)).usage;
  // There is room for a computer that is busy with something else.
  expect(seconds).toBeGreaterThan(0.2);
  expect(seconds).toBeLessThan(0.9);
});

test("what goes wrong is told in words", async () => {
  const fails = (answer: () => Response) => expect(ask(serve(answer))).rejects;
  await fails(() => Response.json({ error: { message: "context is too long" } }, { status: 400 })).toThrow("context is too long");
  await fails(() => new Response("", { status: 502 })).toThrow("answered 502");
  await fails(() => stream(chunk({ content: "a" }), { error: { message: "out of memory" } })).toThrow("out of memory");
  await fails(() => stream(chunk({ content: "a" }))).toThrow("was lost");
  await fails(() => stream(chunk({ content: "a" }, "length"), "[DONE]")).toThrow("too long");
  await expect(ask("http://127.0.0.1:1", { format: "anthropic" as never })).rejects.toThrow("anthropic");
});

test("letters and lines can be divided between packets", async () => {
  const bytes = new TextEncoder().encode('data: {"a":"blå"}\r\n\r\ndata:{"a":2}\n\ndata: [DONE]\n');
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  expect(await Array.fromAsync(eventsIn(body))).toEqual([{ a: "blå" }, { a: 2 }]);
});

test("an answer ends when it is stopped", async () => {
  let isGone = false;
  const abort = new AbortController();
  const url = serve(
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => {
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk({ content: "a" }))}\n\n`));
            // Before the answer has begun, there is nothing to cancel.
            setTimeout(() => abort.abort(), 100);
          },
          cancel: () => void (isGone = true),
        }),
      ),
  );
  await expect(ask(url, { signal: abort.signal })).rejects.toThrow();
  for (let i = 0; i < 100 && !isGone; i++) await Bun.sleep(10);
  expect(isGone).toBeTrue(); // So the model stops too.
});
