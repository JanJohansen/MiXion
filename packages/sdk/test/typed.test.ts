// Checks that known types give exact types in TypeScript. The real test is `bun run check:types`.

import { test } from "bun:test";
import type { createHub as CreateHub } from "../src";

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const expectType = <T>() => <A>(_value: A, _isEqual: Equals<A, T>) => {};

test("types", () => {});

export async function examples(createHub: typeof CreateHub) {
  const hub = createHub();
  const type = await hub.defineType({
    name: "acme.Lamp",
    version: 1,
    extends: "Lamp@1",
    ins: { mode: { type: "enum", options: ["day", "night"], default: "day" } },
    outs: { places: { type: "map", items: { type: "struct", fields: { x: "number" } } } },
    calls: {
      blink: { args: { times: "integer", color: { type: "color", default: "#ffffff" } }, result: { ok: "boolean" } },
    },
  });
  const lamp = await hub.share(type);
  expectType<"day" | "night" | null>()(lamp.ins.mode.value, true);
  expectType<Record<string, { x: number }> | null>()(lamp.outs.places.value, true);
  expectType<boolean | null>()(lamp.ins.on.value, true); // from Switchable, through Lamp
  lamp.outs.brightness.set(5);
  lamp.events.overheated.emit({ temperature: 5 });
  lamp.calls.blink.handle(({ times, color }) => ({ ok: times > 0 && color !== "" }));
  // @ts-expect-error: a string is not a number
  lamp.outs.brightness.set("5");
  // @ts-expect-error: there is no such output
  lamp.outs.missing;
  // @ts-expect-error: the result is required
  lamp.calls.blink.handle(() => {});

  hub.discover("Lamp@1").on("added", async (found) => {
    found.outs.on.subscribe((on, { stale }) => {
      expectType<boolean | null>()(on, true);
      expectType<boolean>()(stale, true);
    });
    await found.calls.identify();
  });
  const remote = hub.object("x/lamp", type);
  expectType<boolean>()((await remote.calls.blink({ times: 1 })).ok, true);
  // @ts-expect-error: `times` is required
  await remote.calls.blink({});

  const unknown = hub.object("x/y", "some.Type@1");
  unknown.port("outs.anything").subscribe((value) => value.whatever);
}
