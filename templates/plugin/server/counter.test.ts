import { expect, test } from "bun:test";
import { createHub } from "@mixion/sdk";
import { shareCounter } from "./counter";

test("counts by the chosen step", async () => {
  const hub = createHub(); // without an address, the hub is inside this program
  const counter = await shareCounter(hub);
  await counter.ins.step.set(5);
  expect(await counter.calls.add()).toEqual({ count: 5 });
  await counter.calls.reset();
  expect(counter.outs.count.value).toBe(0);
  hub.close();
});
