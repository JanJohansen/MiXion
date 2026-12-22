import type { Hub, OwnedObject, TypeDef } from "@mixion/sdk";

const COUNTER = {
  name: "example.Counter",
  version: 1,
  description: "Counts up, by a step that can be changed",
  icon: "plus-circle",
  ins: { step: { type: "integer", min: 1, max: 10, default: 1, description: "How much the call `add` adds" } },
  outs: { count: { type: "integer", description: "The number that has been reached" } },
  calls: {
    add: { description: "Add one step", result: { count: { type: "integer", description: "The new count" } } },
    reset: { description: "Start again from 0" },
  },
} as const satisfies TypeDef;

export async function shareCounter(hub: Hub): Promise<OwnedObject<typeof COUNTER>> {
  const counter = await hub.share(await hub.defineType(COUNTER), {
    key: "counter",
    name: "Example counter",
    description: "The first object of this plugin",
  });
  const { ins, outs, calls } = counter;
  outs.count.set(0);
  calls.add.handle(() => {
    const count = (outs.count.value ?? 0) + (ins.step.value ?? 1);
    outs.count.set(count);
    return { count };
  });
  calls.reset.handle(() => outs.count.set(0));
  return counter;
}
