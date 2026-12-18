// Three simulated buttons. Press one in the Explorer, or on its node in a flow:
//
//   bun examples/buttons.ts [name]

import { createHub } from "@mixion/sdk";

const name = process.argv[2] ?? "Hall";
const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: `example-buttons-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  name: `${name} buttons (example)`,
  wants: { share: ["example.Button"] },
});
hub.onStatus((status) => console.log(`Hub: ${status}`));

const type = await hub.defineType({
  name: "example.Button",
  version: 1,
  description: "A button that can also be pressed from a program",
  icon: "hand-tap",
  events: { pressed: {} },
  calls: { press: {} },
});
for (const key of ["a", "b", "c"]) {
  const button = await hub.share(type, { key, name: `${name} button ${key.toUpperCase()}`, labels: { room: name } });
  button.calls.press.handle(() => {
    console.log(`${key.toUpperCase()} was pressed`);
    button.events.pressed.emit();
  });
}
console.log("Ready");
