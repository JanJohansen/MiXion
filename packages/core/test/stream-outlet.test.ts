import { expect, test } from "bun:test";
import { StreamOutlet } from "../src";

test("only what still waits counts as late", async () => {
  let waiting = 0;
  const outlet = new StreamOutlet({ send: (data) => void (waiting += data instanceof Uint8Array ? data.length : 50), waiting: () => waiting });
  outlet.send(new Uint8Array(100));
  await Bun.sleep(30);
  expect(outlet.delayMs).toBeGreaterThanOrEqual(25);

  // It left long ago, and then a message waits for a moment.
  waiting = 0;
  outlet.send({ op: "opened", sub: 1, run: "a", seq: 0 } as never);
  expect(outlet.delayMs).toBe(0);
  outlet.send(new Uint8Array(100));
  expect(outlet.delayMs).toBeLessThan(25);
});
