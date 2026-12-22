import { expect, test } from "bun:test";
import type { RemoteOut } from "@mixion/sdk";
import type { NodeType } from "@mixion/sdk/node-type";
import { tryNodeType, waitFor, withoutDescription } from "@mixion/sdk/testing";
import nodeTypes from "..";
import { isBetween, minutesOf, untilNextMinute } from "../clock";

const find = (name: string): NodeType => nodeTypes.find(({ type }) => type.name === `time.${name}`)!;

function record(port: RemoteOut<any>): unknown[] {
  const values: unknown[] = [];
  port.subscribe((value) => values.push(value));
  return values;
}

test("Delay passes on every value in order, but later", async () => {
  const { node, stop } = await tryNodeType(find("Delay"), { seconds: 0.1 });
  const values = record(node.outs.output!);
  for (const value of [1, 2, 3]) await node.ins.input!.set(value);
  await Bun.sleep(50);
  expect(values).toEqual([null]);
  await waitFor(node.outs.output!, 3);
  expect(values).toEqual([null, 1, 2, 3]);
  await stop();
});

test("OffDelay turns on at once, and off after a time without interruption", async () => {
  const { node, stop } = await tryNodeType(find("OffDelay"), { seconds: 0.15 });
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
  const { node, stop } = await tryNodeType(find("OffDelay"), { seconds: 1000 });
  await node.ins.input!.set(true);
  await node.ins.input!.set(false);
  expect(await node.outs.output!.get()).toBe(true);
  await node.ins.seconds!.set(0.01);
  await waitFor(node.outs.output!, false);
  await stop();
});

test("Timer runs once, can be stopped, and can repeat", async () => {
  const { node, stop } = await tryNodeType(find("Timer"), { seconds: 0.1 });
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

test("a time can be written in several ways", () => {
  expect(["7", "07:30", " 7.30 ", "0:00", "23:59"].map(minutesOf)).toEqual([420, 450, 450, 0, 1439]);
  expect(["", "24:00", "7:60", "7:5", "night", "-1"].map(minutesOf)).toEqual([null, null, null, null, null, null]);
});

test("it is known if it is between two times, also past midnight and on some days", () => {
  // 2026-12-18 is a Friday.
  const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}:00`);
  const night = (day: number, time: string, days: "every day" | "weekdays" | "weekends" = "every day") => isBetween(at(day, time), "22:00", "6:00", days);
  expect([night(18, "21:59"), night(18, "22:00"), night(19, "05:59"), night(19, "06:00")]).toEqual([false, true, true, false]);
  // The night after Friday is one on a weekday, and the night after Sunday is one in the weekend.
  expect([night(18, "23:00", "weekdays"), night(19, "03:00", "weekdays"), night(19, "23:00", "weekdays")]).toEqual([true, true, false]);
  expect([night(18, "23:00", "weekends"), night(19, "03:00", "weekends"), night(21, "03:00", "weekends"), night(21, "23:00", "weekends")]).toEqual([false, false, true, false]);
  const day = (time: string) => isBetween(at(18, time), "8", "16:30", "every day");
  expect([day("07:59"), day("08:00"), day("16:29"), day("16:30")]).toEqual([false, true, true, false]);
  expect(isBetween(at(18, "12:00"), "8", "8", "every day")).toBe(true);
  expect(isBetween(at(18, "12:00"), "late", "8", "every day")).toBe(null);
  expect([untilNextMinute(60_000), untilNextMinute(119_999)]).toEqual([60_000, 1]);
});

test("TimeOfDay follows its settings at once", async () => {
  const { node, stop } = await tryNodeType(find("TimeOfDay"), { from: "0:00", to: "0:00" });
  await waitFor(node.outs.output!, true);
  await node.ins.to!.set("later");
  await waitFor(node.outs.output!, null);
  await stop();
});

test("every node and port says what it is for", () => expect(withoutDescription(nodeTypes)).toEqual([]));
