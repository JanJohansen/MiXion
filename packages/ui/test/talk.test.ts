import { expect, test } from "bun:test";
import type { SessionEntry } from "@mixion/agent/entries";
import { answersTo, goesOn, latestAnswer, latestMessage, partnerOf, readAloudNow } from "../src/talk-logic";

test("a session decides about its voice before its agent does", () => {
  expect(readAloudNow("agent", "always")).toBe("always");
  expect(readAloudNow("never", "always")).toBe("never");
  expect(readAloudNow("always", "never")).toBe("always");
  expect(readAloudNow(undefined, null)).toBe("spoken");
});

test("a session goes on for ten minutes, with the same agent", () => {
  const last = { session: "pi/1", agent: "chat/house", time: 1000 };
  expect(goesOn(last, "chat/house", 1000 + 9 * 60_000)).toBeTrue();
  expect(goesOn(last, "chat/house", 1000 + 10 * 60_000)).toBeFalse();
  expect(goesOn(last, "chat/other", 1000)).toBeFalse();
  expect(goesOn(null, "chat/house", 1000)).toBeFalse();
});

let time = 0;
const entry = (id: string, content: object) => ({ id, turn: "1", time: ++time, ...content }) as SessionEntry;
const message = (id: string, text: string) => entry(id, { message: { text } });
const answer = (id: string, text: string) => entry(id, { answer: { text } });

test("the answer is what came after the latest message, as it is said", () => {
  const entries = [message("1", "Hello"), answer("2", "Hi!"), message("3", "Where?")];
  expect(latestAnswer(entries)).toBe("");
  const tool = entry("5", { toolCall: { tool: "look", title: "Look", arguments: {} } });
  expect(latestAnswer([...entries, answer("4", "I look"), tool, answer("6", "")])).toBe("I look");
  const marked = "## Paris\nIt is **there**, with `code` and [a link](http://house).\n```ts\n1\n```";
  expect(latestAnswer([answer("1", marked)])).toBe("Paris\nIt is there, with code and a link.\n\n1");
  // What is being written is not in the session yet.
  expect(latestAnswer(entries, { text: "**In** the" })).toBe("In the");
  expect(latestAnswer([...entries, answer("4", "I look")], { text: "" })).toBe("I look");
  expect(latestAnswer([])).toBe("");
});

test("the latest message is known, also before it has an answer", () => {
  const entries = [message("1", "Hello"), answer("2", "Hi!")];
  expect(latestMessage(entries)).toEqual({ id: "1", text: "Hello" });
  expect(latestMessage([...entries, message("3", " Where? ")])).toEqual({ id: "3", text: "Where?" });
  expect(latestMessage([])).toBeNull();
});

test("a request with code has no buttons, since it must be read first", () => {
  expect(answersTo({ options: ["Yes", "No"], code: {} })).toEqual(["Yes", "No"]);
  expect(answersTo({ options: ["Yes"], code: { kind: "function" } })).toEqual([]);
  expect(answersTo({})).toEqual([]);
});

test("the button talks with the first agent until somebody chooses", () => {
  expect(partnerOf(null, ["a", "b"])).toBe("a");
  expect(partnerOf("", ["a"])).toBe(""); // The flows that listen.
  expect(partnerOf("gone", ["a"])).toBe("gone");
  expect(partnerOf(null, [])).toBe("");
});
