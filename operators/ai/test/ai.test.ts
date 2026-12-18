import { expect, test } from "bun:test";
import { tryOperator, withoutDescription } from "@mixion/sdk/testing";
import operators from "..";

async function until(condition: () => unknown): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}

test("a tool is used by one at a time, and the answer goes to the one that waits", async () => {
  const { node, stop } = (await tryOperator(operators[0]!, { seconds: 5 })) as any;
  const used: string[] = [];
  const finished: any[] = [];
  node.events.used.subscribe(({ text }: any) => used.push(text));
  node.events.finished.subscribe((result: any) => finished.push(result));
  await node.calls.answer({ text: "Nobody waits for this" });
  const [a, b] = [await node.calls.use({ text: "a" }), await node.calls.use({ text: "b" })];
  await until(() => used.length === 1);
  await Bun.sleep(30);
  expect(used).toEqual(["a"]);
  await node.calls.answer({ text: "first" });
  await until(() => used.length === 2);
  await node.calls.answer({ text: "second" });
  await until(() => finished.length === 2);
  expect(finished).toEqual([
    { use: a.use, text: "first" },
    { use: b.use, text: "second" },
  ]);
  stop();
});

test("a flow that does not answer ends the use, and the next one begins", async () => {
  const { node, stop } = (await tryOperator(operators[0]!, { seconds: 1 })) as any;
  const used: string[] = [];
  const finished: any[] = [];
  node.events.used.subscribe(({ text }: any) => used.push(text));
  node.events.finished.subscribe((result: any) => finished.push(result));
  await node.calls.use({ text: "a" });
  await node.calls.use({ text: "b" });
  await until(() => used.length === 2);
  expect(finished).toHaveLength(1);
  expect(finished[0].problem).toBe("The flow did not answer within 1 seconds");
  stop();
});

test("every node and port says what it is for", () => expect(withoutDescription(operators)).toEqual([]));
