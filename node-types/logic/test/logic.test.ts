import { expect, test } from "bun:test";
import type { NodeType } from "@mixion/sdk/node-type";
import { tryNodeType, waitFor, withoutDescription } from "@mixion/sdk/testing";
import nodeTypes from "..";

const find = (name: string): NodeType => nodeTypes.find(({ type }) => type.name === `logic.${name}`)!;

/** The inputs, and the output that they give. */
const CASES: [string, Record<string, unknown>, unknown][] = [
  ["Constant", { value: 21.5 }, { value: 21.5 }],
  ["Constant", {}, { value: null }],
  ["Not", { input: true }, { output: false }],
  ["Not", { input: false }, { output: true }],
  ["Not", {}, { output: null }],
  ["Equals", { a: 1, b: 1 }, { output: true }],
  ["Equals", { a: 1, b: "1" }, { output: false }],
  ["Equals", { a: { x: 1, y: [2] }, b: { y: [2], x: 1 } }, { output: true }],
  ["Equals", { a: 1 }, { output: null }],
  ["Select", { condition: true, yes: "a", no: "b" }, { output: "a" }],
  ["Select", { condition: false, yes: "a", no: "b" }, { output: "b" }],
  // The value that is not chosen is not needed.
  ["Select", { condition: true, yes: "a" }, { output: "a" }],
  ["Select", { yes: "a", no: "b" }, { output: null }],
  ["Convert", { input: "21.5" }, { number: 21.5, text: "21.5", boolean: null }],
  ["Convert", { input: "On" }, { number: null, text: "On", boolean: true }],
  ["Convert", { input: 0 }, { number: 0, text: "0", boolean: false }],
  ["Convert", { input: true }, { number: 1, text: "true", boolean: true }],
  ["Show", { input: "a long text" }, { output: "a long text" }],
  ["Convert", { input: "" }, { number: null, text: "", boolean: null }],
  ["Convert", { input: { a: 1 } }, { number: null, text: '{"a":1}', boolean: null }],
];

test("Collect keeps the latest values with their times, and forgets them when somebody wants that", async () => {
  const { node, stop } = await tryNodeType(find("Collect"), { input: 1, most: 3 });
  await waitFor(node.outs.values!, [1]);
  const begin = Date.now();
  for (const [value, list] of [[2, [1, 2]], [3, [1, 2, 3]], [4, [2, 3, 4]]] as const) {
    await node.ins.input!.set(value);
    await waitFor(node.outs.values!, list);
  }
  const points = (await node.outs.points!.get()) as { time: number; value: number }[];
  expect(points.map(({ value }) => value)).toEqual([2, 3, 4]);
  for (const { time } of points) expect(Math.abs(time - begin)).toBeLessThan(5000);
  await node.ins.most!.set(2);
  await waitFor(node.outs.values!, [3, 4]);
  await node.calls.clear!();
  await waitFor(node.outs.points!, []);
  await stop();
});

test("Collect can add a value now and then, also if it is the same", async () => {
  const { node, stop } = await tryNodeType(find("Collect"), { input: 7, every: 0.05 });
  await waitFor(node.outs.values!, [7, 7, 7]);
  await stop();
});

for (const [name, ins, outs] of CASES) {
  test(`${name} ${JSON.stringify(ins)} gives ${JSON.stringify(outs)}`, async () => {
    const { node, stop } = await tryNodeType(find(name), ins);
    for (const [out, value] of Object.entries(outs as object)) {
      expect(await node.outs[out]!.get()).toEqual(value);
    }
    await stop();
  });
}

async function shareSwitches(hub: Awaited<ReturnType<typeof tryNodeType>>["source"], ...keys: string[]) {
  return Promise.all(keys.map((key) => hub.share("Switchable@1", { key })));
}

test("And and Or use every link, and wait until all have a value", async () => {
  for (const [name, results] of [
    ["And", [null, false, true, true]],
    ["Or", [null, true, true, true]],
  ] as const) {
    const { node, source, stop } = await tryNodeType(find(name));
    const [a, b] = await shareSwitches(source, "a", "b");
    a!.outs.on.set(true);
    await source.link(a!.outs.on, node.ins.input!);
    await waitFor(node.outs.output!, true);
    const second = await source.link(b!.outs.on, node.ins.input!);
    await waitFor(node.outs.output!, results[0]);
    b!.outs.on.set(false);
    await waitFor(node.outs.output!, results[1]);
    b!.outs.on.set(true);
    await waitFor(node.outs.output!, results[2]);
    b!.outs.on.set(false);
    await second.remove();
    await waitFor(node.outs.output!, results[3]);
    await stop();
  }
});

test("an output is stale when the source of an input is", async () => {
  const { node, source, stop } = await tryNodeType(find("Not"));
  const [a] = await shareSwitches(source, "a");
  a!.outs.on.set(true);
  await source.link(a!.outs.on, node.ins.input!);
  await waitFor(node.outs.output!, false);
  a!.outs.on.set(true, { stale: true });
  await waitFor(node.outs.output!, false, { stale: true });
  a!.outs.on.set(true);
  await waitFor(node.outs.output!, false);
  await stop();
});

test("Select is not stale because of the value that it does not use", async () => {
  const { node, source, stop } = await tryNodeType(find("Select"), { condition: true, yes: true });
  const [a] = await shareSwitches(source, "a");
  a!.outs.on.set(false, { stale: true });
  await source.link(a!.outs.on, node.ins.no!);
  await waitFor(node.ins.no!, false, { stale: true });
  await waitFor(node.outs.output!, true);
  await node.ins.condition!.set(false);
  await waitFor(node.outs.output!, false, { stale: true });
  await stop();
});

test("Fallback replaces a value that has been stale for a time, until it is back", async () => {
  const { node, source, stop } = await tryNodeType(find("Fallback"), { fallback: false, after: 0.1 });
  const [a] = await shareSwitches(source, "a");
  a!.outs.on.set(true);
  await source.link(a!.outs.on, node.ins.value!);
  await waitFor(node.outs.value!, true);
  a!.outs.on.set(true, { stale: true });
  await waitFor(node.outs.value!, true, { stale: true });
  await waitFor(node.outs.value!, false);
  a!.outs.on.set(true);
  await waitFor(node.outs.value!, true);
  await Bun.sleep(150);
  expect(await node.outs.value!.get()).toBe(true);
  await stop();
});

test("Fallback also helps if there never was a value", async () => {
  const { node, stop } = await tryNodeType(find("Fallback"), { fallback: 5, after: 0.05 });
  await waitFor(node.outs.value!, 5);
  await stop();
});

test("OnChange reports changes, but not the first value", async () => {
  const { node, stop } = await tryNodeType(find("OnChange"));
  const events: string[] = [];
  node.events.changed!.subscribe(({ value }) => events.push(`changed ${value}`));
  node.events.turnedOn!.subscribe(() => events.push("on"));
  node.events.turnedOff!.subscribe(() => events.push("off"));
  await node.ins.input!.set(false);
  await node.ins.input!.set(true);
  await node.ins.input!.set(true);
  await node.ins.input!.set(false);
  await node.ins.input!.set(7);
  await Bun.sleep(5);
  expect(events).toEqual(["changed true", "on", "changed false", "off", "changed 7"]);
  await stop();
});

test("Log remembers earlier values", async () => {
  const { node, stop } = await tryNodeType(find("Log"));
  for (const value of [1, "two", { three: 3 }]) await node.ins.input!.set(value);
  const { entries } = await node.ins.input!.history({ last: 10 });
  expect(entries.map((entry) => "value" in entry && entry.value)).toEqual([1, "two", { three: 3 }]);
  await stop();
});

test("Initial has its first value until it gets another one", async () => {
  const { node, source, stop } = await tryNodeType(find("Initial"), { initial: 20 });
  await waitFor(node.outs.value!, 20);
  const type = await source.defineType({ name: "x.Sensor", version: 1, outs: { value: "number" } });
  const sensor = await source.share(type, { key: "sensor" });
  await source.link(sensor.outs.value, node.ins.value!);
  await Bun.sleep(5);
  expect(await node.outs.value!.get()).toBe(20); // The sensor has nothing to say yet.
  sensor.outs.value.set(5);
  await waitFor(node.outs.value!, 5);
  await node.ins.initial!.set(30);
  await Bun.sleep(5);
  expect(await node.outs.value!.get()).toBe(5);
  await stop();
});

test("Text sends a text with values in it", async () => {
  const { node, stop } = await tryNodeType(find("Text"), { text: "It is {a} at {b}. {a}, {e} {}", a: 21.5 });
  const sent: unknown[] = [];
  node.events.sent!.subscribe((data: unknown) => sent.push(data));
  expect(await node.outs.text!.get()).toBeNull();
  await expect(node.calls.send!()).rejects.toThrow("not known yet");
  await node.ins.b!.set("home $& {a}");
  await waitFor(node.outs.text!, "It is 21.5 at home $& {a}. 21.5, {e} {}");
  await node.calls.send!();
  await Bun.sleep(5);
  expect(sent).toEqual([{ text: "It is 21.5 at home $& {a}. 21.5, {e} {}" }]);
  await stop();
});

test("Text box sends what is entered, and remembers it", async () => {
  const { node, stop } = await tryNodeType(find("TextBox"));
  const sent: unknown[] = [];
  node.events.entered!.subscribe((data: unknown) => sent.push(data));
  for (const text of ["Hello", "Hello"]) await node.calls.enter!({ text });
  await waitFor(node.outs.text!, "Hello");
  await Bun.sleep(5);
  expect(sent).toEqual([{ text: "Hello" }, { text: "Hello" }]);
  await stop();
});

test("Send sends the value that it has", async () => {
  const { node, stop } = await tryNodeType(find("Send"));
  const sent: unknown[] = [];
  node.events.sent!.subscribe((data: unknown) => sent.push(data));
  await expect(node.calls.send!()).rejects.toThrow("no value");
  await node.ins.value!.set(false);
  await node.calls.send!();
  await Bun.sleep(5);
  expect(sent).toEqual([{ value: false }]);
  await stop();
});

test("every node and port says what it is for", () => expect(withoutDescription(nodeTypes)).toEqual([]));
