import { expect, test } from "bun:test";
import { answersTo, goesOn, latestAnswer, latestQuestion, partnerOf, readAloudNow } from "../src/talk-logic";

test("a conversation decides about its voice before its agent does", () => {
  expect(readAloudNow("agent", "always")).toBe("always");
  expect(readAloudNow("never", "always")).toBe("never");
  expect(readAloudNow("always", "never")).toBe("always");
  expect(readAloudNow(undefined, null)).toBe("spoken");
});

test("a conversation goes on for ten minutes, with the same agent", () => {
  const last = { session: "pi/1", agent: "chat/house", time: 1000 };
  expect(goesOn(last, "chat/house", 1000 + 9 * 60_000)).toBeTrue();
  expect(goesOn(last, "chat/house", 1000 + 10 * 60_000)).toBeFalse();
  expect(goesOn(last, "chat/other", 1000)).toBeFalse();
  expect(goesOn(null, "chat/house", 1000)).toBeFalse();
});

test("the answer is what came after the latest question, as it is said", () => {
  const said = (role: string, text: string) => ({ role, text });
  const messages = { "1": said("user", "Hello"), "2": said("assistant", "Hi!"), "3": said("user", "Where?") };
  expect(latestAnswer(messages)).toBe("");
  expect(latestAnswer({ ...messages, "4": said("assistant", "I look"), "5": said("tool", "found"), "6": said("assistant", "") })).toBe("I look");
  const marked = "## Paris\nIt is **there**, with `code` and [a link](http://house).\n```ts\n1\n```";
  expect(latestAnswer({ "1": said("assistant", marked) })).toBe("Paris\nIt is there, with code and a link.\n\n1");
  expect(latestAnswer(null)).toBe("");
});

test("the latest question is known, also before it has an answer", () => {
  const messages = { "1": { role: "user", text: "Hello" }, "2": { role: "assistant", text: "Hi!" } };
  expect(latestQuestion(messages)).toEqual({ id: "1", text: "Hello" });
  expect(latestQuestion({ ...messages, "3": { role: "user", text: " Where? " } })).toEqual({ id: "3", text: "Where?" });
  expect(latestQuestion(null)).toBeNull();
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
