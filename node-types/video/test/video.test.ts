import { expect, test } from "bun:test";
import { tryNodeType, withoutDescription } from "@mixion/sdk/testing";
import nodeTypes from "..";
import { whileSeen } from "@mixion/sdk/controls";

test("the program of the node does not receive the video, so a camera can rest", async () => {
  const { node, stop } = await tryNodeType(nodeTypes[0]!, {});
  expect(await node.ins.on!.get()).toBe(true);
  expect(Object.keys(nodeTypes[0]!.type.ins!)).toEqual(["video", "audio", "on"]);
  await stop();
});

test("an element is seen if it is in view and its page is in front", () => {
  let look = (_: { isIntersecting: boolean }[]) => {};
  const observer = class {
    constructor(onLook: typeof look) {
      look = onLook;
    }
    observe() {}
    disconnect() {
      look = () => {};
    }
  };
  const before = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = observer as never;
  const page = Object.assign(new EventTarget(), { hidden: false });
  const told: boolean[] = [];
  const stop = whileSeen({ ownerDocument: page } as never, (isSeen) => told.push(isSeen));
  look([{ isIntersecting: false }]);
  expect(told).toEqual([]);
  look([{ isIntersecting: false }, { isIntersecting: true }]);
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  look([{ isIntersecting: false }]);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  expect(told).toEqual([true, false]);
  look([{ isIntersecting: true }]);
  expect(told).toEqual([true, false, true]);
  stop();
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  expect(told).toHaveLength(3);
  globalThis.IntersectionObserver = before;
});

test("every node and port says what it is for", () => expect(withoutDescription(nodeTypes)).toEqual([]));
