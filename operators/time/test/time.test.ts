import { expect, test } from "bun:test";
import type { RemoteOut } from "@mixion/sdk";
import type { Operator } from "@mixion/sdk/operator";
import { tryOperator, waitFor, withoutDescription } from "@mixion/sdk/testing";
import operators from "..";

const find = (name: string): Operator => operators.find(({ type }) => type.name === `time.${name}`)!;

function record(port: RemoteOut<any>): unknown[] {
  const values: unknown[] = [];
  port.subscribe((value) => values.push(value));
  return values;
}

test("Delay passes on every value in order, but later", async () => {
  const { node, stop } = await tryOperator(find("Delay"), { seconds: 0.1 });
  const values = record(node.outs.output!);
  for (const value of [1, 2, 3]) await node.ins.input!.set(value);
  await Bun.sleep(50);
  expect(values).toEqual([null]);
  await waitFor(node.outs.output!, 3);
  expect(values).toEqual([null, 1, 2, 3]);
  await stop();
});

test("OffDelay turns on at once, and off after a time without interruption", async () => {
  const { node, stop } = await tryOperator(find("OffDelay"), { seconds: 0.15 });
  const values = record(node.outs.output!);
  await node.ins.input!.set(false);
  await node.ins.input!.set(true);
  await waitFor(node.outs.output!, true);
  await node.ins.input!.set(false);
  await Bun.sleep(80);
  await node.ins.input!.set(true); // starts over
  await node.ins.input!.set(false);
  await Bun.sleep(100);
  expect(values).toEqual([null, false, true]);
  await waitFor(node.outs.output!, false);
  expect(values).toEqual([null, false, true, false]);
  await stop();
});

test("the time of an OffDelay can be changed while it runs", async () => {
  const { node, stop } = await tryOperator(find("OffDelay"), { seconds: 1000 });
  await node.ins.input!.set(true);
  await node.ins.input!.set(false);
  expect(await node.outs.output!.get()).toBe(true);
  await node.ins.seconds!.set(0.01);
  await waitFor(node.outs.output!, false);
  await stop();
});

test("Timer runs once, can be stopped, and can repeat", async () => {
  const { node, stop } = await tryOperator(find("Timer"), { seconds: 0.1 });
  let finished = 0;
  node.events.finished!.subscribe(() => finished++);
  expect(await node.outs.running!.get()).toBe(false);

  await node.calls.start!();
  await waitFor(node.outs.running!, true);
  const left = (await node.outs.endsAt!.get()) - Date.now();
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThanOrEqual(100);
  await waitFor(node.outs.running!, false);
  await waitFor(node.outs.endsAt!, 0);
  await Bun.sleep(5);
  expect(finished).toBe(1);

  await node.calls.start!();
  await node.calls.stop!();
  await Bun.sleep(150);
  expect(finished).toBe(1);

  await node.ins.repeat!.set(true);
  await node.calls.start!();
  await Bun.sleep(350);
  expect(finished).toBeGreaterThanOrEqual(3);
  expect(await node.outs.running!.get()).toBe(true);
  await stop();
  const before = finished;
  await Bun.sleep(150);
  expect(finished).toBe(before); // It stops together with its flow.
});

test("every node and port says what it is for", () => expect(withoutDescription(operators)).toEqual([]));
