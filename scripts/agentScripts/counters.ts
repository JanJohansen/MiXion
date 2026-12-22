// For ports.mjs: values that change all the time, and values that are large.
import { createHub } from "@mixion/sdk";

const hub = createHub({ url: process.env.MIXION_URL!, uid: "example-counters", name: "Counters", wants: { share: ["example.*"] } });
const Counters = await hub.defineType({
  name: "example.Counters",
  version: 1,
  description: "Values that change all the time",
  icon: "timer",
  outs: {
    fast: { type: "integer", default: 0, description: "Counts 100 times each second" },
    lines: { type: "list", items: "string", description: "The latest 200 lines" },
    essay: { type: "string", default: "", description: "A text that grows" },
  },
});
const { outs } = await hub.share(Counters, { key: "counters", name: "Counters", description: "Three numbers and texts for a test" });
let count = 0;
setInterval(() => {
  outs.fast.set(++count);
  if (count % 10 > 0) return;
  outs.lines.set(Array.from({ length: 200 }, (_, line) => `Line ${count - line} of the log`));
  outs.essay.set(`${count} ${"and so on ".repeat(500)}`);
}, 10);
console.log("Ready");
