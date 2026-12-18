// A simulated motion sensor, to try flows with. Press Enter to make something move, and again
// to make it stop:
//
//   bun examples/motion.ts [name]

import { createHub } from "@mixion/sdk";

const name = process.argv[2] ?? "Hall";
const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: `example-motion-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  name: `${name} motion (example)`,
  wants: { share: ["acme.MotionSensor"] },
});
hub.onStatus((status) => console.log(`Hub: ${status}`));

const type = await hub.defineType({
  name: "acme.MotionSensor",
  version: 1,
  description: "Tells if something moves",
  icon: "person-simple-walk",
  tags: ["sensor"],
  outs: { active: "boolean", battery: { type: "number", unit: "%" } },
});
const sensor = await hub.share(type, { key: "motion", name: `${name} motion`, labels: { room: name } });
sensor.outs.active.set(false);
sensor.outs.battery.set(87);
console.log("Ready. Press Enter to start and stop the movement");

for await (const _ of console) {
  sensor.outs.active.set(!sensor.outs.active.value);
  console.log(sensor.outs.active.value ? "Something moves" : "Nothing moves");
}
