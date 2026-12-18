import { expect, test } from "bun:test";
import { tryOperator, withoutDescription } from "@mixion/sdk/testing";
import operators from "..";

const CASES: [string, Record<string, unknown>, unknown][] = [
  ["Compare", { value: 5, limit: 5 }, false],
  ["Compare", { value: 5, is: "at least", limit: 5 }, true],
  ["Compare", { value: 5, is: "below", limit: 5 }, false],
  ["Compare", { value: 5, is: "at most", limit: 5 }, true],
  ["Compare", { limit: 5 }, null],
  ["Scale", { input: 50 }, 0.5],
  ["Scale", { input: 150 }, 1],
  ["Scale", { input: 150, limit: false }, 1.5],
  ["Scale", { input: 25, toMin: 100, toMax: 0 }, 75],
  ["Scale", { input: -5, toMin: 100, toMax: 0 }, 100],
  ["Scale", { input: 5, fromMin: 3, fromMax: 3 }, null],
];

for (const [name, ins, output] of CASES) {
  test(`${name} ${JSON.stringify(ins)} gives ${output}`, async () => {
    const operator = operators.find(({ type }) => type.name === `math.${name}`)!;
    const { node, stop } = await tryOperator(operator, ins);
    expect(await node.outs.output!.get()).toBe(output as never);
    await stop();
  });
}

test("every node and port says what it is for", () => expect(withoutDescription(operators)).toEqual([]));
