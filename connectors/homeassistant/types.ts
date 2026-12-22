import type { TypeDef } from "@mixion/sdk";

const KELVIN = { type: "integer", unit: "K", min: 1000, max: 12_000, label: "Colour temperature" } as const;
const COLOR = { type: "color", label: "Colour" } as const;
const CELSIUS = { type: "number", unit: "°C" } as const;
const PERCENT = { type: "number", min: 0, max: 100, unit: "%" } as const;
const COVER_STATES = ["open", "opening", "closed", "closing"] as const;
const MODES = ["off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"] as const;
const ACTIONS = ["off", "idle", "heating", "preheating", "cooling", "defrosting", "drying", "fan"] as const;
const LOCK_STATES = ["locked", "locking", "unlocked", "unlocking", "open", "opening", "jammed"] as const;
const ALARM_STATES = [
  "disarmed",
  "armed_home",
  "armed_away",
  "armed_night",
  "armed_vacation",
  "armed_custom_bypass",
  "pending",
  "arming",
  "disarming",
  "triggered",
] as const;

export const CONNECTION = {
  name: "homeassistant.Connection",
  version: 1,
  description: "The connection to Home Assistant, and why it does not work",
  icon: "house-line",
  tags: ["system"],
  outs: {
    status: {
      type: "enum",
      options: ["connecting", "connected", "refused"],
      description: "When it is refused, it does not try again until the settings have been changed",
    },
    error: { type: "string", default: "" },
    version: { type: "string", default: "", description: "The version of Home Assistant" },
    entities: { type: "integer", default: 0, description: "How many of its entities are objects in MiXion" },
    leftOut: { type: "map", items: "integer", default: {}, description: "How many are not, and what they are" },
  },
} as const satisfies TypeDef;

/** A sensor with one value. */
const sensor = <const N extends string, const O>(name: N, icon: string, description: string, outs: O) =>
  ({ name: `homeassistant.${name}`, version: 1, description, icon, tags: ["sensor"], outs }) as const;

/** In the order in which they must be registered, with parents first. */
export const TYPES = [
  {
    name: "homeassistant.WhiteLamp",
    version: 1,
    extends: "Lamp@1",
    description: "A lamp that can be warm or cold white",
    ins: { colorTemperature: KELVIN },
    outs: { colorTemperature: { ...KELVIN, description: "Not set while the lamp shows a colour" } },
  },
  {
    name: "homeassistant.ColorLamp",
    version: 1,
    extends: "Lamp@1",
    description: "A lamp with colours",
    ins: { color: COLOR },
    outs: { color: { ...COLOR, description: "Not set while the lamp is white" } },
  },
  {
    name: "homeassistant.WhiteAndColorLamp",
    version: 1,
    extends: ["homeassistant.WhiteLamp@1", "homeassistant.ColorLamp@1"],
    description: "A lamp with colours, which can also be warm or cold white. The last one that is set is used",
  },
  {
    name: "homeassistant.Cover",
    version: 1,
    description: "A blind, curtain, gate or something else that opens and closes",
    icon: "garage",
    outs: { state: { type: "enum", options: COVER_STATES } },
    calls: { open: {}, close: {}, stop: {} },
  },
  {
    name: "homeassistant.PositionCover",
    version: 1,
    extends: "homeassistant.Cover@1",
    description: "A cover that can be partly open",
    ins: { position: { ...PERCENT, description: "100 is fully open" } },
    outs: { position: PERCENT },
  },
  {
    name: "homeassistant.Thermostat",
    version: 1,
    extends: "TemperatureSensor@1",
    description: "Heats or cools a room",
    icon: "thermometer-hot",
    ins: {
      target: { ...CELSIUS, description: "The wanted temperature" },
      mode: { type: "enum", options: MODES },
    },
    outs: {
      target: CELSIUS,
      mode: { type: "enum", options: MODES },
      action: { type: "enum", options: ACTIONS, description: "What it does at the moment" },
    },
  },
  {
    name: "homeassistant.Lock",
    version: 1,
    description: "Shows whether something is locked",
    icon: "lock",
    outs: { locked: "boolean", state: { type: "enum", options: LOCK_STATES } },
  },
  {
    name: "homeassistant.Camera",
    version: 1,
    extends: "VideoSource@1",
    description: "A camera. It gives single pictures, and only while somebody watches",
    icon: "video-camera",
    tags: ["camera", "video"],
    outs: {
      video: { type: "video", description: "Single pictures, as JPEG" },
      error: { type: "string", default: "", persist: false, description: "Why there are no pictures" },
    },
  },
  {
    name: "homeassistant.Alarm",
    version: 1,
    description: "Shows the state of an alarm",
    icon: "siren",
    outs: { triggered: "boolean", state: { type: "enum", options: ALARM_STATES } },
  },
  {
    name: "homeassistant.Button",
    version: 1,
    description: "A button in Home Assistant. It can be pressed there and from here",
    icon: "hand-tap",
    tags: ["button"],
    outs: { time: { type: "time", description: "When it was last pressed" } },
    events: { pressed: {} },
    calls: { press: {} },
  },
  {
    name: "homeassistant.EventSensor",
    version: 1,
    description: "Tells when something happens. The label `kind` says what, if that is known",
    icon: "bell",
    tags: ["sensor"],
    outs: { time: { type: "time", description: "When something last happened" } },
    events: { happened: { data: { type: { type: "string", description: "As Home Assistant calls it" } } } },
  },
  {
    name: "homeassistant.ButtonSensor",
    version: 1,
    extends: "homeassistant.EventSensor@1",
    description: "A button on the wall, a remote control or a door bell. Not all of them can do all three",
    icon: "hand-tap",
    tags: ["button"],
    outs: {
      down: { type: "boolean", description: "It is held down at the moment. Only for buttons that have a position" },
      position: {
        type: "integer",
        description:
          "0 is not pressed. For Matter buttons, when their entity Current switch position is enabled in Home Assistant",
      },
    },
    events: {
      single: { description: "Pressed once" },
      double: { description: "Pressed twice" },
      long: { description: "Held down" },
    },
  },
  sensor("MotionSensor", "person-simple-walk", "Notices movement, or that somebody is there", { motion: "boolean" }),
  sensor("ContactSensor", "door-open", "Notices whether a door, window or something else is open", { open: "boolean" }),
  sensor("BinarySensor", "toggle-left", "Something that is on or off. The label `kind` says what", { on: "boolean" }),
  sensor("PowerSensor", "lightning", "Measures electric power", { power: { type: "number", unit: "W" } }),
  sensor("EnergySensor", "plug", "Counts energy", { energy: { type: "number", unit: "kWh" } }),
  sensor("HumiditySensor", "drop", "Measures humidity", { humidity: { type: "number", unit: "%" } }),
  sensor("LightSensor", "sun", "Measures how light it is", { illuminance: { type: "number", unit: "lx" } }),
  sensor("PressureSensor", "gauge", "Measures the pressure of the air or something else", {
    pressure: { type: "number", unit: "hPa" },
  }),
  sensor("Co2Sensor", "wind", "Measures CO₂ in the air", { co2: { type: "number", unit: "ppm" } }),
  sensor("VoltageSensor", "wave-sine", "Measures a voltage", { voltage: { type: "number", unit: "V" } }),
  sensor("CurrentSensor", "wave-sine", "Measures an electric current", { current: { type: "number", unit: "A" } }),
  sensor("NumberSensor", "gauge", "Something else with a number. The label `kind` says what, if that is known", {
    value: "number",
    unit: { type: "string", default: "" },
  }),
  sensor("TextSensor", "text-t", "Something with a text", { text: "string" }),
  sensor("TimeSensor", "clock", "Something that happens at a time, such as the next sunrise", { time: "time" }),
] as const satisfies TypeDef[];
