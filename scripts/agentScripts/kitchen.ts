// A pretended kitchen for tablet.mjs: two lamps that can be warm or cold, a temperature and a humidity.
// It prints how the lamps are, each time one of them is set.
import { createHub } from "../../packages/sdk/src";

const hub = createHub({
  url: process.env.MIXION_URL ?? "",
  uid: "example-kitchen",
  name: "Pretended kitchen",
  wants: { share: ["Lamp", "TemperatureSensor", "example.*"] },
});
const KELVIN = { type: "integer", unit: "K", min: 2200, max: 6500, label: "Colour temperature" } as const;
const WhiteLamp = await hub.defineType({
  name: "example.WhiteLamp",
  version: 1,
  extends: "Lamp@1",
  ins: { colorTemperature: KELVIN },
  outs: { colorTemperature: KELVIN },
});
const HumiditySensor = await hub.defineType({
  name: "example.HumiditySensor",
  version: 1,
  tags: ["sensor"],
  outs: { humidity: { type: "number", unit: "%" } },
});

const lamps: Record<string, { on: boolean; brightness: number; colorTemperature: number }> = {
  table: { on: true, brightness: 60, colorTemperature: 2700 },
  counter: { on: false, brightness: 100, colorTemperature: 4000 },
};
for (const [key, now] of Object.entries(lamps)) {
  const lamp = await hub.share(WhiteLamp, { key, name: `Kitchen ${key}`, labels: { room: "Kitchen" } });
  // As a real one: it is dark when it is off, and remembers what it was asked for.
  const tell = () => {
    lamp.outs.on.set(now.on);
    lamp.outs.brightness.set(now.on ? now.brightness : 0);
    lamp.outs.colorTemperature.set(now.colorTemperature);
  };
  tell();
  for (const name of ["on", "brightness", "colorTemperature"] as const) {
    (lamp.ins[name] as any).onChange((value: never) => {
      if (value === null) return;
      now[name] = value;
      tell();
      console.log(JSON.stringify(lamps));
    });
  }
}
const air = await hub.share("TemperatureSensor@1", { key: "temperature", name: "Kitchen temperature", labels: { room: "Kitchen" } });
air.outs.temperature.set(21.4);
const damp = await hub.share(HumiditySensor, { key: "humidity", name: "Kitchen humidity", labels: { room: "Kitchen" } });
damp.outs.humidity.set(43);
console.log("The kitchen is shared");
