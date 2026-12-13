// A type that nobody else has heard of. Start it while the Explorer is open:
//
//   bun examples/new-type.ts

import { createHub } from "@mixion/sdk";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: "example-coffee",
  name: "Coffee machine (example)",
  wants: { share: ["example.*"], control: ["Lamp"] },
});

const CoffeeMachine = await hub.defineType({
  name: "example.CoffeeMachine",
  version: 1,
  description: "Shows every kind of control that a type can lead to",
  tags: ["kitchen"],
  ins: {
    strength: { type: "enum", options: ["mild", "normal", "strong"], default: "normal" },
    temperature: { type: "number", min: 80, max: 96, step: 0.5, unit: "°C", default: 92 },
    cups: { type: "integer", min: 1, max: 12, default: 2, label: "Number of cups" },
    light: { type: "color", default: "#ff8800", label: "Display light" },
    greeting: { type: "string", maxLength: 40, default: "Good morning" },
    nextStart: { type: "time", label: "Next start" },
    display: { type: "ref", of: "Lamp@1", description: "A lamp to blink when the coffee is ready" },
    water: {
      type: "struct",
      fields: { hardness: { type: "integer", min: 0, max: 30 }, filtered: "boolean" },
      default: { hardness: 12, filtered: true },
    },
    recipes: {
      type: "map",
      items: { type: "struct", fields: { grams: "number", millilitres: "number" } },
      default: { espresso: { grams: 18, millilitres: 36 } },
    },
  },
  outs: {
    status: { type: "enum", options: ["ready", "brewing", "empty"] },
    progress: { type: "number", min: 0, max: 100, unit: "%" },
    beans: { type: "number", unit: "g" },
  },
  events: {
    finished: { data: { cups: "integer", seconds: "number" } },
  },
  calls: {
    brew: {
      description: "Start brewing",
      args: { cups: { type: "integer", min: 1, max: 12, default: 1 }, name: { type: "string", default: "" } },
      result: { seconds: "number" },
    },
    refill: { description: "Fill up with beans" },
  },
});

const machine = await hub.share(CoffeeMachine, {
  key: "machine",
  name: "Coffee machine",
  labels: { room: "kitchen" },
  keep: { "events.finished": 100 },
});
const { ins, outs, events, calls } = machine;
outs.status.set("ready");
outs.progress.set(0);
outs.beans.set(250);

calls.brew.handle(({ cups }) => {
  if (outs.status.value === "brewing") throw new Error("It is brewing already");
  const grams = cups * 9;
  if ((outs.beans.value ?? 0) < grams) {
    outs.status.set("empty");
    throw new Error(`There are not enough beans for ${cups} cups`);
  }
  outs.status.set("brewing");
  const seconds = cups * 2;
  let elapsed = 0;
  const timer = setInterval(async () => {
    elapsed += 0.1;
    outs.progress.set(Math.min(100, Math.round((elapsed / seconds) * 100)));
    if (elapsed < seconds) return;
    clearInterval(timer);
    outs.beans.set((outs.beans.value ?? 0) - grams);
    outs.progress.set(0);
    outs.status.set("ready");
    events.finished.emit({ cups, seconds });
    const display = ins.display.value;
    if (display) await hub.object(display, "Lamp@1").calls.identify().catch(console.warn);
  }, 100);
  return { seconds };
});
calls.refill.handle(() => {
  outs.beans.set(250);
  outs.status.set("ready");
});

// An offer: others can create as many timers as they like.
const Timer = await hub.defineType({
  name: "example.Timer",
  version: 1,
  description: "Counts seconds",
  ins: { running: { type: "boolean", default: true }, interval: { type: "number", min: 0.1, unit: "s", default: 1 } },
  outs: { count: "integer" },
  events: { tick: {} },
  calls: { reset: {} },
});
await hub.offer(Timer, { label: "Timer", category: "Time" }, (node) => {
  let timer: ReturnType<typeof setInterval>;
  const restart = () => {
    clearInterval(timer);
    if (!node.ins.running.value) return;
    timer = setInterval(() => {
      node.outs.count.set((node.outs.count.value ?? 0) + 1);
      node.events.tick.emit();
    }, (node.ins.interval.value ?? 1) * 1000);
  };
  node.outs.count.set(0);
  node.ins.running.onChange(restart);
  node.ins.interval.onChange(restart);
  node.calls.reset.handle(() => node.outs.count.set(0));
  restart();
  return () => clearInterval(timer);
});
console.log("The coffee machine is on");
