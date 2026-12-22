import { expect, test } from "bun:test";
import { findTerms, type Term } from "./check-terms";

const TERMS: Term[] = [
  { before: /conversation/i, now: "session", except: [{ file: /^b\.ts$/, line: /"conversations"/, why: "A folder" }] },
  { before: /\bouts\b/, now: "output", isProse: true },
];

test("an earlier term is found in code, documents and the names of files", () => {
  expect(findTerms("a.ts", "const a = 1;\nconst conversation = 2;", TERMS)).toEqual(['a.ts:2: "conversation" is now session']);
  expect(findTerms("web/Conversation.vue", "", TERMS)).toEqual(['web/Conversation.vue: the name has "Conversation", which is now session']);
  expect(findTerms("a.md", "One\r\ntwo conversations", TERMS)).toHaveLength(1);
});

test("an exception counts for its file and its line only", () => {
  expect(findTerms("b.ts", 'join("conversations")', TERMS)).toEqual([]);
  expect(findTerms("b.ts", "a conversation", TERMS)).toHaveLength(1);
  expect(findTerms("c.ts", 'join("conversations")', TERMS)).toHaveLength(1);
});

test("the names in the code are allowed in the code of a document, but not in its sentences", () => {
  const text = "Its outs are here.\n```ts\nlamp.outs.on\n```\nThe code has `outs`.";
  expect(findTerms("a.md", text, TERMS)).toEqual(['a.md:1: "outs" is now output']);
  expect(findTerms("a.ts", "lamp.outs.on", TERMS)).toEqual([]);
});

test("what tells about the time before is left out", () => {
  expect(findTerms("docs/archive/STEPS.md", "a conversation", TERMS)).toEqual([]);
});
