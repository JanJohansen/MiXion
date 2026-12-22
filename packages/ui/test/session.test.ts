import { expect, test } from "bun:test";
import type { SessionEntry } from "@mixion/agent/entries";
import { addPart, itemsOf, mergeSaved, type Partial } from "../src/session-logic";

const partial = (text: string, thinking = "", id = "a"): Partial => ({ id, turn: "t", text, thinking });
const part = (at: number, text: string, id = "a") => ({ id, turn: "t", part: "text" as const, at, text });

test("the parts of an answer are added in their place, also when they overlap with what was saved", () => {
  let shown: Partial | null = partial("Cop");
  const add = (at: number, text: string) => (shown = addPart(shown, part(at, text)))?.text;
  expect(add(3, "en")).toBe("Copen");
  expect(add(3, "en")).toBe("Copen"); // It was there already.
  expect(add(4, "nha")).toBe("Copenha");
  expect(add(9, "!")).toBe("Copenha"); // Something is missing before it.
  // The next answer begins with its first part. Somebody who comes later waits for what is saved.
  expect(addPart(shown, part(0, "x", "b"))).toEqual(partial("x", "", "b"));
  expect(addPart(null, part(5, "x"))).toBeNull();
});

test("what was saved is used, unless the parts are ahead of it", () => {
  const shown = partial("Copenhagen is", "Hm");
  expect(mergeSaved(shown, partial("Copen", "Hmm"))).toEqual(partial("Copenhagen is", "Hmm"));
  expect(mergeSaved(shown, partial("Aarhus", "Oh"))).toEqual(partial("Aarhus", "Oh"));
  expect(mergeSaved(shown, partial("New", "", "b"))).toEqual(partial("New", "", "b"));
  // It is complete, and is shown until the session has it.
  expect(mergeSaved(shown, null)).toBe(shown);
  expect(mergeSaved(null, { id: "a" })).toEqual({ id: "a", turn: "", text: "", thinking: "" });
});

test("what is in a session is shown, with the results and the replies where they belong", () => {
  let time = 0;
  const entry = (id: string, content: object) => ({ id, turn: "m", time: ++time, ...content }) as SessionEntry;
  const entries = [
    entry("m", { message: { text: "Go", by: { client: "tablet" } } }),
    entry("s", { systemPrompt: "Be kind" }),
    entry("c1", { toolCall: { tool: "run", title: "Run dir", arguments: { command: "dir" } } }),
    entry("q1", { approvalRequest: { title: "Run dir?", text: "dir" } }),
    entry("p1", { reply: { request: "q1", answer: "Yes", by: { user: "ada" } } }),
    entry("r1", { toolResult: { toolCall: "c1", text: "a.txt" } }),
    entry("c2", { toolCall: { tool: "look", title: "Look", arguments: {} } }),
    entry("q2", { question: { title: "Which one?" } }),
    entry("u", { usage: { input: 1, output: 1 } }),
    entry("a", { answer: { text: "Half", isStopped: true } }),
    entry("e", { error: "It failed" }),
    entry("n", { video: { file: "x" } }),
  ];
  const short = (waiting?: Set<string>, writing: Partial | null = null) =>
    itemsOf(entries, writing, waiting).map((item) => ("status" in item ? `${item.kind} ${item.status}` : item.kind)).join(", ");
  expect(short()).toBe("message, text, toolCall done, request, toolCall running, request, answer, error, unknown");
  // A request that somebody can answer now has buttons instead.
  expect(short(new Set(["q2"]), partial("New"))).toBe("message, text, toolCall done, request, toolCall running, answer, error, unknown, answer");
  const [message, , tool, request] = itemsOf(entries, null);
  expect(message).toMatchObject({ text: "Go", by: { client: "tablet" } });
  expect(tool).toMatchObject({ title: "Run dir", output: "a.txt", input: '{\n  "command": "dir"\n}' });
  expect(request).toMatchObject({ title: "Run dir?", answer: "Yes", by: { user: "ada" } });
  expect(itemsOf(entries, null).at(-1)).toEqual({ kind: "unknown", id: "n", name: "video" });
});
