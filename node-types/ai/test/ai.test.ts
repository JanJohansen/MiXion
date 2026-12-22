import { expect, test } from "bun:test";
import { tryNodeType, withoutDescription } from "@mixion/sdk/testing";
import nodeTypes from "..";

/** The tool, and another program with the call that `run` can be linked to. */
async function setUp(ins: object = {}) {
  const trial = await tryNodeType(nodeTypes[0]!, { ...ins });
  const node = trial.node as any;
  const used: string[] = [];
  node.events.used.subscribe(({ text }: any) => used.push(text));
  const type = await trial.source.defineType({
    name: "acme.Answerer",
    version: 1,
    calls: { tell: { args: { text: "string" }, result: { text: "string" } } },
  });
  const answerer = await trial.source.share(type, { key: "answerer" });
  return { ...trial, node, used, answerer, link: () => trial.source.link(node.callers.run, answerer.calls.tell) };
}

test("several use a tool at once, and each gets the result of its own call", async () => {
  const { node, used, answerer, link, stop } = await setUp();
  await link();
  const ms: Record<string, number> = { slow: 60, quick: 0 };
  answerer.calls.tell.handle(async ({ text }) => {
    await Bun.sleep(ms[text]!);
    return { text: `${text} result` };
  });
  const order: string[] = [];
  const use = (text: string) => node.calls.use({ text }).then((result: any) => (order.push(text), result));
  expect(await Promise.all([use("slow"), use("quick")])).toEqual([{ text: "slow result" }, { text: "quick result" }]);
  expect(order).toEqual(["quick", "slow"]);
  expect(used).toEqual(["slow", "quick"]);
  await stop();
});

test("without a link from `run`, a use is over at once", async () => {
  const { node, used, stop } = await setUp();
  expect(await node.calls.use({ text: "a" })).toEqual({ text: "" });
  await Bun.sleep(10);
  expect(used).toEqual(["a"]);
  await stop();
});

test("a use ends with an error when the call fails, and when it takes too long", async () => {
  const { node, answerer, link, stop } = await setUp({ seconds: 1 });
  await link();
  answerer.calls.tell.handle(({ text }) => {
    if (text === "bad") throw new Error("Not that");
    return new Promise(() => {});
  });
  await expect(node.calls.use({ text: "bad" })).rejects.toThrow("Not that");
  await expect(node.calls.use({ text: "long" })).rejects.toThrow("The flow did not answer within 1 seconds");
  await stop();
});

test("only so many can use it at once", async () => {
  const { node, answerer, link, stop } = await setUp();
  await link();
  const ends: (() => void)[] = [];
  answerer.calls.tell.handle(({ text }) => new Promise((resolve) => ends.push(() => resolve({ text }))));
  const uses = Array.from({ length: 50 }, (_, index) => node.calls.use({ text: `${index}` }));
  await expect(node.calls.use({ text: "one more" })).rejects.toThrow("Too many use it already");
  while (ends.length < 50) await Bun.sleep(5);
  for (const end of ends) end();
  expect((await Promise.all(uses)).at(-1)).toEqual({ text: "49" });
  await stop();
});

test("whoever waits is told when the flow stops", async () => {
  const { node, answerer, link, stop } = await setUp();
  await link();
  answerer.calls.tell.handle(() => new Promise(() => {}));
  const waiting = node.calls.use({ text: "a" });
  waiting.catch(() => {});
  await Bun.sleep(20);
  await stop();
  await expect(waiting).rejects.toThrow();
});

test("every node and port says what it is for", () => expect(withoutDescription(nodeTypes)).toEqual([]));
