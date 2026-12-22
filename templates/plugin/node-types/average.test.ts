import { expect, test } from "bun:test";
import { tryNodeType } from "@mixion/sdk/testing";
import nodeTypes from ".";

test("the average of one number is that number", async () => {
  const { node, stop } = await tryNodeType(nodeTypes[0]!, { input: 5 });
  expect(await node.outs.output!.get()).toBe(5);
  await stop();
});
