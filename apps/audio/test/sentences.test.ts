import { expect, test } from "bun:test";
import { Sentences, speakable, together } from "../server/sentences";

/** As it comes from a model: a few letters at a time. */
function divide(text: string, size = 3): string[] {
  const sentences = new Sentences();
  const found: string[] = [];
  for (let at = 0; at < text.length; at += size) found.push(...sentences.add(text.slice(at, at + size)));
  return [...found, ...sentences.end()];
}

test.each([
  ["The lamp is on. It is late!", ["The lamp is on.", "It is late!"]],
  ["It is 21.5 degrees. Dr. Jones called at 7 p.m. today.", ["It is 21.5 degrees.", "Dr. Jones called at 7 p.m.", "today."]],
  ["Yes", ["Yes"]],
  ["Really?! \"No way.\" Fine…", ["Really?!", '"No way."', "Fine…"]],
  ["It is twelve degrees outside, and it will rain, I think. It is late, and dark, and cold outside.", [
    "It is twelve degrees outside,",
    "and it will rain, I think.",
    "It is late, and dark, and cold outside.",
  ]],
  ["Yes, I have. Bye", ["Yes, I have.", "Bye"]],
  ["Here:\n- one\n- two\n\n1. First\n2. Second", ["Here:", "one", "two", "1. First", "2. Second"]],
  ["Do this:\n```sh\nrm -rf x. Yes.\n```\nDone.", ["Do this:", "Done."]],
  ["```\nnever closed", []],
  ["", []],
  ["… 👍 ---", []],
])("%j", (text, pieces) => {
  expect(divide(text)).toEqual(pieces);
  expect(divide(text, 1)).toEqual(pieces);
});

test("a very long sentence is divided between words", () => {
  const pieces = divide("word ".repeat(200));
  expect(pieces.length).toBeGreaterThan(3);
  for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(300);
  expect(pieces.join(" ").split(" ")).toHaveLength(200);
  expect(divide("x".repeat(1000)).join("")).toBe("x".repeat(1000));
});

test.each([
  ["**The hall** is `on`", "The hall is on"],
  ["## Weather", "Weather"],
  ["See [the page](https://example.com/a?b=c) now", "See the page now"],
  ["Go to https://www.example.com/a/b today", "Go to example.com today"],
  ["*Very* warm, 2 * 3 * 4", "Very warm, 2 * 3 * 4"],
  ["| Hall | 21 °C |", "Hall , 21 degrees"],
  ["|---|:--|", ""],
  ["snake_case_name", "snake_case_name"],
  ["Good morning ☀️!", "Good morning !"],
  ["Outside,", "Outside,"],
])("%j is read as %j", (text, spoken) => {
  expect(speakable(text)).toBe(spoken);
});

test("pieces are said together, up to a length, and lines without a sign at the end are kept apart", () => {
  const pieces = ["Here:", "one", "two", "It is late,", '"and dark."', "Bye"];
  expect(together(pieces, 20)).toBe("Here: one. two.");
  expect(together(pieces, 100)).toBe('It is late, "and dark." Bye');
  expect(pieces).toEqual([]);
  expect(together(["A very long sentence.", "More."], 5)).toBe("A very long sentence.");
});
