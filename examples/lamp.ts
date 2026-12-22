// A simulated lamp and thermometer in a Bun program:
//
//   bun examples/lamp.ts [name]

import { createHub } from "@mixion/sdk";

const name = process.argv[2] ?? "Garden";
const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: `example-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  name: `${name} (example)`,
  wants: { share: ["Lamp", "TemperatureSensor"] },
});
hub.onStatus((status) => console.log(`Hub: ${status}`));

const lamp = await hub.share("Lamp@1", { key: "lamp", name: `${name} lamp`, labels: { room: name } });
/** A lamp that is off gives no light, but remembers what it was asked for. */
const showBrightness = () => lamp.outs.brightness.set(lamp.ins.on.value ? lamp.ins.brightness.value : 0);
lamp.ins.on.onChange((on, { by, source }) => {
  console.log(`${on ? "On" : "Off"}, by ${source ?? by.client}`);
  lamp.outs.on.set(on);
  showBrightness();
});
lamp.ins.brightness.onChange(showBrightness);
lamp.outs.on.set(false);
lamp.outs.brightness.set(0);
lamp.calls.identify.handle(() => console.log("* blink *"));

const sensor = await hub.share("TemperatureSensor@1", {
  key: "temperature",
  name: `${name} temperature`,
  labels: { room: name },
  keep: { "outs.temperature": 1000 },
});
let temperature = 20;
setInterval(() => {
  temperature += (Math.random() - 0.5) / 2;
  sensor.outs.temperature.set(Math.round(temperature * 10) / 10);
}, 1000);
