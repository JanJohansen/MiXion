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
    error: { type: "string", default: "", description: "Why there is no connection" },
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
    ins: { colorTemperature: { ...KELVIN, description: "How warm or cold the white light should be. A low number is warm" } },
    outs: { colorTemperature: { ...KELVIN, description: "Not set while the lamp shows a colour" } },
  },
  {
    name: "homeassistant.ColorLamp",
    version: 1,
    extends: "Lamp@1",
    description: "A lamp with colours",
    ins: { color: { ...COLOR, description: "The colour that the lamp should have" } },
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
    outs: { state: { type: "enum", options: COVER_STATES, description: "Whether the cover is open or closed, or is moving" } },
    calls: { open: { description: "Open the cover" }, close: { description: "Close the cover" }, stop: { description: "Stop the cover where it is" } },
  },
  {
    name: "homeassistant.PositionCover",
    version: 1,
    extends: "homeassistant.Cover@1",
    description: "A cover that can be partly open",
    ins: { position: { ...PERCENT, description: "100 is fully open" } },
    outs: { position: { ...PERCENT, description: "How open the cover is. 100 is fully open" } },
  },
  {
    name: "homeassistant.Thermostat",
    version: 1,
    extends: "TemperatureSensor@1",
    description: "Heats or cools a room",
    icon: "thermometer-hot",
    ins: {
      target: { ...CELSIUS, description: "The wanted temperature" },
      mode: { type: "enum", options: MODES, description: "How the thermostat should work" },
    },
    outs: {
      target: { ...CELSIUS, description: "The temperature that the thermostat tries to reach" },
      mode: { type: "enum", options: MODES, description: "How the thermostat works" },
      action: { type: "enum", options: ACTIONS, description: "What it does at the moment" },
    },
  },
  {
    name: "homeassistant.Lock",
    version: 1,
    description: "Shows whether something is locked",
    icon: "lock",
    outs: {
      locked: { type: "boolean", description: "Whether it is locked" },
      state: { type: "enum", options: LOCK_STATES, description: "What the lock does, also while it moves or if it is stuck" },
    },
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
    outs: {
      triggered: { type: "boolean", description: "Whether the alarm is going off" },
      state: { type: "enum", options: ALARM_STATES, description: "Whether and how the alarm is armed" },
    },
  },
  {
    name: "homeassistant.Button",
    version: 1,
    description: "A button in Home Assistant. It can be pressed there and from here",
    icon: "hand-tap",
    tags: ["button"],
    outs: { time: { type: "time", description: "When it was last pressed" } },
    events: { pressed: { description: "Somebody has pressed the button" } },
    calls: { press: { description: "Press the button" } },
  },
  {
    name: "homeassistant.EventSensor",
    version: 1,
    description: "Tells when something happens. The label `kind` says what, if that is known",
    icon: "bell",
    tags: ["sensor"],
    outs: { time: { type: "time", description: "When something last happened" } },
    events: { happened: { description: "What the sensor watches has happened", data: { type: { type: "string", description: "As Home Assistant calls it" } } } },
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
  sensor("MotionSensor", "person-simple-walk", "Notices movement, or that somebody is there", { motion: { type: "boolean", description: "Whether there is movement, or somebody is there" } }),
  sensor("ContactSensor", "door-open", "Notices whether a door, window or something else is open", { open: { type: "boolean", description: "Whether it is open" } }),
  sensor("BinarySensor", "toggle-left", "Something that is on or off. The label `kind` says what", { on: { type: "boolean", description: "Whether it is on" } }),
  sensor("PowerSensor", "lightning", "Measures electric power", { power: { type: "number", unit: "W", description: "The power that is used now" } }),
  sensor("EnergySensor", "plug", "Counts energy", { energy: { type: "number", unit: "kWh", description: "The energy that has been counted so far" } }),
  sensor("HumiditySensor", "drop", "Measures humidity", { humidity: { type: "number", unit: "%", description: "The relative humidity" } }),
  sensor("LightSensor", "sun", "Measures how light it is", { illuminance: { type: "number", unit: "lx", description: "How light it is" } }),
  sensor("PressureSensor", "gauge", "Measures the pressure of the air or something else", {
    pressure: { type: "number", unit: "hPa", description: "The pressure" },
  }),
  sensor("Co2Sensor", "wind", "Measures CO₂ in the air", { co2: { type: "number", unit: "ppm", description: "How much CO₂ is in the air" } }),
  sensor("VoltageSensor", "wave-sine", "Measures a voltage", { voltage: { type: "number", unit: "V", description: "The voltage" } }),
  sensor("CurrentSensor", "wave-sine", "Measures an electric current", { current: { type: "number", unit: "A", description: "The current" } }),
  sensor("NumberSensor", "gauge", "Something else with a number. The label `kind` says what, if that is known", {
    value: { type: "number", description: "The number" },
    unit: { type: "string", default: "", description: "The unit of the number, if it has one" },
  }),
  sensor("TextSensor", "text-t", "Something with a text", { text: { type: "string", description: "The text" } }),
  sensor("TimeSensor", "clock", "Something that happens at a time, such as the next sunrise", { time: { type: "time", description: "When it happens" } }),
] as const satisfies TypeDef[];
