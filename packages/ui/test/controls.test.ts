import { expect, test } from "bun:test";
import type { Body, ControlNode } from "@mixion/sdk/controls";
import { bodiesIn, createControls, showBody } from "../src/controls";

const show = () => {};
const area = () => ({ replaceChildren() {} }) as unknown as HTMLElement;

test("only controls that can be used are used, and the others are told", () => {
  const problems: string[] = [];
  const read = (exported: unknown) => [...bodiesIn(exported, (text) => problems.push(text)).keys()];
  expect(read({ "a.A@1": { body: { height: 100, show } }, "a.B@1": {} })).toEqual(["a.A@1"]);
  expect(problems).toEqual([]);
  expect(read(undefined)).toEqual([]);
  expect(read({ "a.A@1": { body: { height: 5, show } }, "a.B@1": { body: { height: 50 } }, "a.C@1": { body: { height: 50, width: 9999, show } } })).toEqual([]);
  expect(problems).toHaveLength(4);
});

test("controls are read again when a plugin has changed or gone", async () => {
  let list: { id: string; title: string; address: string }[] = [];
  const loaded: string[] = [];
  const warnings: string[] = [];
  const controls = createControls({
    list: async () => list,
    load: async (address) => {
      loaded.push(address);
      if (address.includes("broken")) throw new Error("no");
      return { default: { [`${address}@1`]: { body: { height: 100, show } } } };
    },
    warn: (text) => warnings.push(text),
  });
  const types = () => [...controls.bodies.value.keys()].sort();
  const plugin = (id: string, address: string) => ({ id, title: id, address });
  list = [plugin("a", "a.1"), plugin("b", "broken")];
  await controls.look();
  await controls.look();
  expect(types()).toEqual(["a.1@1"]);
  expect(loaded).toEqual(["a.1", "broken", "broken"]); // It is tried again, but told once.
  expect(warnings).toHaveLength(1);
  list = [plugin("a", "a.2"), plugin("b", "b.1")];
  await controls.look();
  expect(types()).toEqual(["a.2@1", "b.1@1"]);
  list = [];
  await controls.look();
  expect(types()).toEqual([]);
});

test("a control uses its own ports, its mistakes are shown, and everything ends with it", async () => {
  const listeners = new Map<string, (value: unknown) => void>();
  const object = {
    id: "x/y",
    descriptor: { name: "Y" },
    port: (name: string) =>
      Object.assign(async (args: { by: number }) => args.by + 1, {
        subscribe: (listener: (value: unknown) => void) => (listeners.set(name, listener), () => listeners.delete(name)),
        set: async (value: number) => {
          if (value > 5) throw new Error("too much");
        },
      }),
  };
  const problems: string[] = [];
  let node!: ControlNode;
  let ends = 0;
  const seen: unknown[] = [];
  const start = (show: Body["show"]) => showBody({ height: 100, show }, area(), object as never, (text) => problems.push(text));
  const end = start((place) => {
    node = place.node;
    node.watch("outs.a", (value) => {
      if (value === "bad") throw new Error("cannot draw");
      seen.push(value);
    });
    return () => void ends++;
  });
  listeners.get("outs.a")!(1);
  listeners.get("outs.a")!("bad");
  listeners.get("outs.a")!(2);
  expect(seen).toEqual([1, 2]);
  expect(problems).toEqual(["cannot draw"]);
  expect(await node.set("ins.b", 9)).toBeFalse();
  expect(problems.at(-1)).toBe("too much");
  expect(await node.set("ins.b", 1)).toBeTrue();
  expect(problems.at(-1)).toBe("");
  expect(await node.call("calls.c", { by: 1 })).toBe(2);
  expect(() => node.watch("calls.c", () => {})).toThrow("must be a port");

  end();
  end();
  expect([listeners.size, ends]).toEqual([0, 1]);
  start(() => {
    throw new Error("not today");
  });
  start((async () => {
    throw new Error("later");
  }) as never);
  await Bun.sleep(1);
  expect(problems.slice(-2)).toEqual(["not today", "later"]);
});

test("a control can receive a stream, until it stops or its area goes away", () => {
  const open = new Map<string, { onData: (data: unknown, info: object) => void; onOpen(): void; options: object }>();
  const object = {
    id: "x/y",
    descriptor: { name: "Y" },
    port: (name: string) => ({
      listen: (onData: never, { onOpen, onClose: _, ...options }: any) => {
        open.set(name, { onData, onOpen, options });
        return () => open.delete(name);
      },
    }),
  };
  const problems: string[] = [];
  const seen: unknown[] = [];
  let stop = () => {};
  const body: Body = {
    height: 100,
    show({ node }) {
      stop = node.listen("ins.video", (data) => seen.push(data), { maxLatencyMs: 100, onOpen: () => seen.push("open") });
      node.listen("outs.audio", () => {
        throw new Error("too loud");
      });
      node.listen("calls.video", () => {});
    },
  };
  const end = showBody(body, area(), object as never, (text) => problems.push(text));
  expect(problems.splice(0).join()).toContain("must be a port");
  open.get("ins.video")!.onOpen();
  open.get("ins.video")!.onData("a", {});
  open.get("outs.audio")!.onData("b", {});
  expect([seen, problems]).toEqual([["open", "a"], ["too loud"]]);
  expect(open.get("ins.video")!.options).toEqual({ maxLatencyMs: 100 });
  stop();
  expect([...open.keys()]).toEqual(["outs.audio"]);
  end();
  expect(open.size).toBe(0);
});
