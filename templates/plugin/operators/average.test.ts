import { expect, test } from "bun:test";
import { tryOperator } from "@mixion/sdk/testing";
import operators from ".";

test("the average of one number is that number", async () => {
  const { node, stop } = await tryOperator(operators[0]!, { input: 5 });
  expect(await node.outs.output!.get()).toBe(5);
  await stop();
});
