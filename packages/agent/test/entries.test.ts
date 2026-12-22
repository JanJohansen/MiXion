import { expect, test } from "bun:test";
import { afterRetries, type Content, contextOf, forEverybody, latestAnswer, latestMessage, type SessionEntry } from "../src/entries";

let time = 0;
const entry = (id: string, turn: string, content: Content): SessionEntry => ({ id, turn, time: ++time, ...content });
const message = (id: string) => entry(id, id, { message: { text: id } });
const answer = (id: string, turn: string) => entry(id, turn, { answer: { text: id } });
const idsOf = (entries: readonly SessionEntry[]) => entries.map(({ id, turn }) => `${id}/${turn}`).join(" ");

test("a retry replaces everything after the message, and what comes late from the replaced turn", () => {
  const entries = [
    message("m1"), answer("a1", "m1"), message("m2"), answer("a2", "m2"),
    entry("r1", "r1", { retry: { message: "m2" } }), answer("late", "m2"), answer("a3", "r1"),
  ];
  expect(idsOf(afterRetries(entries))).toBe("m1/m1 a1/m1 m2/r1 a3/r1");
  // Also when it is tried several times.
  entries.push(entry("r2", "r2", { retry: { message: "m2" } }), answer("later", "r1"), answer("a4", "r2"), message("m3"));
  expect(idsOf(afterRetries(entries))).toBe("m1/m1 a1/m1 m2/r2 a4/r2 m3/m3");
  // Somebody who has only read the end does not have the message.
  expect(idsOf(afterRetries(entries.slice(3)))).toBe("a2/m2 late/m2 a3/r1 later/r1 a4/r2 m3/m3");
});

test("a model gets the latest summary, and what it does not replace", () => {
  const entries = [
    message("m1"), answer("a1", "m1"), message("m2"),
    entry("s1", "m2", { summary: { text: "short", firstKept: "m2" } }), answer("a2", "m2"),
    entry("d", "m2", { data: { "pi.Harness": [1] } }), message("m3"),
  ];
  expect(idsOf(contextOf(entries.slice(0, 3)))).toBe("m1/m1 a1/m1 m2/m2");
  expect(idsOf(contextOf(entries))).toBe("s1/m2 m2/m2 a2/m2 m3/m3");
  entries.push(entry("s2", "m3", { summary: { text: "shorter", firstKept: "gone" } }), answer("a3", "m3"));
  expect(idsOf(contextOf(entries))).toBe("s2/m3 a3/m3");
});

test("the latest message and its answer are found", () => {
  const entries = [message("m1"), answer("a1", "m1"), entry("empty", "m1", { answer: { text: " " } })];
  expect([latestMessage(entries)?.id, latestAnswer(entries)]).toEqual(["m1", "a1"]);
  expect([latestMessage([]), latestAnswer([...entries, message("m2")])]).toEqual([null, ""]);
});

test("what everybody gets is not too long, and does not have what only a harness type needs", () => {
  expect(forEverybody(entry("d", "m", { data: { "pi.Harness": [1] } }))).toBeNull();
  const short = message("m");
  expect(forEverybody(short)).toEqual(short);
  expect(forEverybody(entry("a", "m", { answer: { text: "x".repeat(50_000) } }))).toMatchObject({ isShortened: true, answer: { text: "x".repeat(20_000) } });
  const call = (args: object) => entry("t", "m", { toolCall: { tool: "look", title: "Look", arguments: args as never } });
  // The hub does not send null inside a value.
  expect(forEverybody(call({ a: null, b: [null] }))).toMatchObject({ toolCall: { arguments: { a: "null", b: ["null"] } } });
  const many = call({ list: Array(100_000).fill("abc") });
  expect(forEverybody(many)).toEqual({ id: "t", turn: "m", time: many.time, isShortened: true, toolCall: { tool: "look", title: "Look", arguments: {} } });
});
