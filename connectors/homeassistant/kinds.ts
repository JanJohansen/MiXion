// What an entity in Home Assistant is in MiXion: its type, its values and its commands.
// https://developers.home-assistant.io/docs/core/entity

import { isEqual, type Json } from "@mixion/core";
import type { EntityState } from "./states";
import { TYPES } from "./types";

/** An action in Home Assistant, without the entity that it is for. */
export interface Command {
  domain: string;
  service: string;
  data?: Record<string, unknown>;
}

export type Values = Record<string, Json>;

export interface Kind {
  type: string;
  /** What sort of sensor it is, for those that have no type of their own. */
  label?: string;
  /** The values of the outputs. Inputs and outputs with the same name are about the same thing. */
  read(state: EntityState): Values;
  /** Outputs that keep their value while it is off, when Home Assistant does not tell them. */
  keepsWhenOff?: string[];
  /** What outputs tell while it is off, whatever it remembers. Its inputs keep what it remembers. */
  tellsWhenOff?: Values;
  /** What to do when inputs have been set. `isOn` is what it will be when earlier commands are done. */
  plan?(wanted: Values, state: EntityState, isOn: boolean): { commands: Command[]; later?: string[] };
  calls?: Record<string, (state: EntityState) => Command>;
  /** It has the outputs `video` and `error`, which get the pictures of a camera. */
  hasPictures?: boolean;
  /** For entities whose state is the time when something last happened: which events that was. */
  events?(state: EntityState): { event: string; data?: Values }[];
  /** It is on its way, so what it is now is not what it will be. */
  isMoving?(state: EntityState): boolean;
}

export interface Choices {
  locks?: boolean;
  alarms?: boolean;
  cameras?: boolean;
}

export const isAvailable = ({ state }: EntityState) => state !== "unavailable";

/** Undefined for entities that are left out, or if it cannot be seen yet what it is. */
export function kindOf(id: string, entity: EntityState, choices: Choices = {}, unit = "°C"): Kind | undefined {
  const domain = id.split(".")[0]!;
  switch (domain) {
    case "light":
      return lightKind(entity);
    case "switch":
    case "input_boolean":
      return { type: "Switchable@1", read: readOn, plan: switchPlan(domain) };
    case "sensor":
      return sensorKind(entity);
    case "binary_sensor":
      return binaryKind(entity);
    case "event":
      return eventKind(entity);
    case "button":
    case "input_button":
      return buttonKind(domain);
    case "cover":
      return coverKind(entity);
    case "climate":
      return climateKind(unit);
    case "lock":
      return choices.locks ? LOCK : undefined;
    case "alarm_control_panel":
      return choices.alarms ? ALARM : undefined;
    case "camera":
      return choices.cameras ? CAMERA : undefined;
  }
}

const numberOf = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  return numberOf(Number(value));
};
const round = (value: number, digits: number) => Number(value.toFixed(digits));
const oneOf = (options: readonly string[], value: unknown) => (options.includes(value as string) ? (value as string) : null);
const isOneOf = (values: unknown, ...wanted: string[]) =>
  Array.isArray(values) && values.some((value) => wanted.includes(value));
const featuresOf = ({ attributes }: EntityState) => numberOf(attributes.supported_features) ?? 0;
const readOn = ({ state }: EntityState) => ({ on: onOff(state) }) as Values;
const onOff = (state: string) => (state === "on" ? true : state === "off" ? false : null);
const optionsOf = (type: string, port: string): readonly string[] =>
  (TYPES.find(({ name }) => name === type) as any).outs[port].options;

const switchPlan = (domain: string) => (wanted: Values) => ({
  commands: [{ domain, service: wanted.on ? "turn_on" : "turn_off" }],
});

// --- Lights ---

const FLASH = 8;
const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];

/** Home Assistant has 1 to 255. A lamp that is on and has 0 % would be turned off. */
const toLevel = (percent: number) => Math.min(255, Math.max(1, Math.round(percent * 2.55)));
const toPercent = (level: number | null) => (level === null ? null : Math.max(1, Math.round(level / 2.55)));
const toRgb = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
const toColor = (rgb: unknown) =>
  Array.isArray(rgb) && rgb.length === 3
    ? `#${rgb.map((part) => Math.round(Number(part)).toString(16).padStart(2, "0")).join("")}`
    : null;

function lightKind(entity: EntityState): Kind | undefined {
  const modes = entity.attributes.supported_color_modes;
  if (!Array.isArray(modes)) return undefined;
  const hasColor = isOneOf(modes, ...COLOR_MODES);
  const hasWhite = modes.includes("color_temp");
  if (!hasColor && !hasWhite && !isOneOf(modes, "brightness", "white")) {
    return { type: "Switchable@1", read: readOn, plan: switchPlan("light") };
  }
  const name = hasColor && hasWhite ? "WhiteAndColorLamp" : hasColor ? "ColorLamp" : "WhiteLamp";
  return {
    type: hasColor || hasWhite ? `homeassistant.${name}@1` : "Lamp@1",
    keepsWhenOff: ["brightness", "color", "colorTemperature"],
    tellsWhenOff: { brightness: 0 },
    read: (state) => {
      const { brightness, rgb_color, color_temp_kelvin, color_mode } = state.attributes;
      return {
        on: onOff(state.state),
        brightness: toPercent(numberOf(brightness)),
        ...(hasColor && { color: COLOR_MODES.includes(color_mode) ? toColor(rgb_color) : null }),
        ...(hasWhite && { colorTemperature: color_mode === "color_temp" ? kelvinOf(color_temp_kelvin) : null }),
      };
    },
    plan: ({ on, brightness, color, colorTemperature }, { attributes }, isOn) => {
      const extras = Object.entries({ brightness, color, colorTemperature });
      if (!(on ?? isOn)) {
        // Home Assistant has no way to say what a lamp will be when it is turned on.
        const later = extras.filter(([, value]) => value !== undefined).map(([port]) => port);
        return { commands: on === undefined ? [] : [{ domain: "light", service: "turn_off" }], later };
      }
      const { min_color_temp_kelvin: min = 0, max_color_temp_kelvin: max = Infinity } = attributes;
      const data = {
        ...(brightness !== undefined && { brightness: toLevel(brightness as number) }),
        ...(color !== undefined && { rgb_color: toRgb(color as string) }),
        ...(colorTemperature !== undefined && {
          color_temp_kelvin: Math.min(max ?? Infinity, Math.max(min ?? 0, colorTemperature as number)),
        }),
      };
      return { commands: [{ domain: "light", service: "turn_on", data }] };
    },
    ...(featuresOf(entity) & FLASH && {
      calls: { identify: () => ({ domain: "light", service: "turn_on", data: { flash: "short" } }) },
    }),
  };
}

const kelvinOf = (value: unknown) => {
  const kelvin = numberOf(value);
  return kelvin === null ? null : Math.min(12_000, Math.max(1000, Math.round(kelvin)));
};

/** True if a device that was asked for one of them can answer with the other, after rounding. */
export function isSame(port: string, wanted: Json, actual: Json | undefined): boolean {
  if (wanted === null || actual === null || actual === undefined) return false;
  if (port === "brightness") return toPercent(toLevel(wanted as number)) === actual;
  if (port === "position") return Math.round(wanted as number) === actual;
  if (port === "target") return Math.abs((wanted as number) - (actual as number)) < 0.06;
  // Lamps count in millionths, so neighbouring values are the same for them.
  if (port === "colorTemperature") return Math.abs(1e6 / (wanted as number) - 1e6 / (actual as number)) <= 1.5;
  if (port === "color") return isSameColor(wanted as string, actual as string);
  return isEqual(wanted, actual);
}

/** Home Assistant answers with the same colour at full brightness, and not always precisely. */
function isSameColor(a: string, b: string): boolean {
  const [first, second] = [a, b].map((color) => {
    const rgb = toRgb(color);
    const most = Math.max(...rgb);
    return rgb.map((part) => (most === 0 ? 255 : (part * 255) / most));
  }) as [number[], number[]];
  return first.every((part, index) => Math.abs(part - second[index]!) <= 10);
}

// --- Sensors ---

/** Sensors with a type of their own: the port, and what to multiply with for each unit. */
const MEASURES: Record<string, { type: string; port: string; units: Record<string, number> }> = {
  power: { type: "PowerSensor", port: "power", units: { mW: 1e-3, W: 1, kW: 1e3, MW: 1e6 } },
  energy: {
    type: "EnergySensor",
    port: "energy",
    units: { Wh: 1e-3, kWh: 1, MWh: 1e3, GWh: 1e6, MJ: 1 / 3.6, GJ: 1e3 / 3.6 },
  },
  humidity: { type: "HumiditySensor", port: "humidity", units: { "%": 1 } },
  illuminance: { type: "LightSensor", port: "illuminance", units: { lx: 1 } },
  pressure: { type: "PressureSensor", port: "pressure", units: { Pa: 0.01, hPa: 1, mbar: 1, kPa: 10, bar: 1000 } },
  carbon_dioxide: { type: "Co2Sensor", port: "co2", units: { ppm: 1 } },
  voltage: { type: "VoltageSensor", port: "voltage", units: { mV: 1e-3, V: 1, kV: 1e3 } },
  current: { type: "CurrentSensor", port: "current", units: { mA: 1e-3, A: 1 } },
};
MEASURES.atmospheric_pressure = MEASURES.pressure!;

const TEXT_CLASSES = ["date", "enum"];

function sensorKind(entity: EntityState): Kind | undefined {
  const { device_class: kind, unit_of_measurement: unit, state_class } = entity.attributes;
  const label = typeof kind === "string" ? { label: kind } : {};
  if (kind === "temperature" && ["°C", "°F", "K"].includes(unit)) {
    return { type: "TemperatureSensor@1", read: ({ state }) => ({ temperature: toCelsius(numberOf(state), unit) }) };
  }
  const measure = Object.hasOwn(MEASURES, kind) ? MEASURES[kind] : undefined;
  const factor = measure && Object.hasOwn(measure.units, unit) ? measure.units[unit] : undefined;
  if (measure && factor !== undefined) {
    return {
      type: `homeassistant.${measure.type}@1`,
      read: ({ state }) => {
        const value = numberOf(state);
        // Without the small errors of numbers in computers, such as 1234.5600000000001.
        return { [measure.port]: value === null ? null : Number((value * factor).toPrecision(12)) };
      },
    };
  }
  if (kind === "timestamp" || kind === "uptime") {
    const read = ({ state }: EntityState) => ({ time: numberOf(Date.parse(state)) });
    return { type: "homeassistant.TimeSensor@1", read };
  }
  if (unit !== undefined || state_class !== undefined || (kind !== undefined && !TEXT_CLASSES.includes(kind))) {
    return {
      type: "homeassistant.NumberSensor@1",
      ...label,
      read: ({ state }) => ({ value: numberOf(state), unit: typeof unit === "string" ? unit : "" }),
    };
  }
  if (kind === undefined && isUnknown(entity)) return undefined;
  const read = (now: EntityState) => ({ text: isUnknown(now) ? null : now.state });
  return { type: "homeassistant.TextSensor@1", ...label, read };
}

const isUnknown = ({ state }: EntityState) => state === "unknown" || state === "unavailable";

function toCelsius(value: number | null, unit: unknown): number | null {
  if (value === null) return null;
  if (unit === "°F") return round(((value - 32) * 5) / 9, 2);
  return unit === "K" ? round(value - 273.15, 2) : value;
}

const CONTACTS = ["door", "garage_door", "opening", "window"];
const MOTIONS = ["motion", "occupancy"];

function binaryKind(entity: EntityState): Kind | undefined {
  const kind = entity.attributes.device_class;
  if (kind === undefined && !isAvailable(entity)) return undefined;
  if (MOTIONS.includes(kind)) {
    return { type: "homeassistant.MotionSensor@1", read: ({ state }) => ({ motion: onOff(state) }) };
  }
  if (CONTACTS.includes(kind)) {
    return { type: "homeassistant.ContactSensor@1", read: ({ state }) => ({ open: onOff(state) }) };
  }
  return { type: "homeassistant.BinarySensor@1", ...(kind && { label: String(kind) }), read: readOn };
}

// --- Buttons and other events ---

const readTime = ({ state }: EntityState) => ({ time: numberOf(Date.parse(state)) });

const buttonKind = (domain: string): Kind => ({
  type: "homeassistant.Button@1",
  read: readTime,
  events: () => [{ event: "pressed" }],
  calls: { press: () => ({ domain, service: "press" }) },
});

/**
 * What makers call the same thing. Many tell about one press several times, such as when it begins
 * and ends, so only the first of these that a button has is used.
 */
const PRESSES = {
  single: [
    ...["single", "single_press", "single_push", "single_click", "click", "ring", "multi_press_1", "short_release"],
    ...["press_end", "short_press", "press", "pressed", "button_press", "initial_press", "press_start"],
  ],
  double: ["double", "double_press", "double_push", "double_click", "multi_press_2"],
  long: ["long", "long_press", "long_push", "long_click", "hold", "long_press_start", "long_press_end"],
};
/** Not from Home Assistant: the state of another entity of the same button. */
export const POSITION = "mixion_position";
/** The number of presses is told in `multi_press_count`. */
const COUNTED = "multi_press_end";

function eventKind(entity: EntityState): Kind | undefined {
  const { event_types: types, device_class: kind } = entity.attributes;
  if (!Array.isArray(types)) return undefined;
  const names = new Map<string, string>();
  for (const [event, known] of Object.entries(PRESSES)) {
    const name = known.find((other) => types.includes(other));
    if (name) names.set(name, event);
  }
  const hasSingle = [...names.values()].includes("single");
  const pressOf = ({ event_type: type, multi_press_count: count }: Record<string, any>): string | undefined => {
    if (type !== COUNTED) return names.get(type);
    return count === 2 ? "double" : count === 1 && !hasSingle ? "single" : undefined;
  };
  const isButton = kind === "button" || kind === "doorbell" || (kind === undefined && names.size > 0);
  return {
    type: `homeassistant.${isButton ? "ButtonSensor" : "EventSensor"}@1`,
    ...(typeof kind === "string" && kind !== "button" && { label: kind }),
    read: (state) => {
      if (!isButton) return readTime(state);
      const position = numberOf(state.attributes[POSITION]);
      return { ...readTime(state), position, down: position === null ? null : position > 0 };
    },
    events: ({ attributes }) => {
      const press = isButton && pressOf(attributes);
      const happened = { event: "happened", data: { type: String(attributes.event_type ?? "") } };
      return [happened, ...(press ? [{ event: press }] : [])];
    },
  };
}

// --- Covers and thermostats ---

const SET_POSITION = 4;
const COVER = optionsOf("homeassistant.Cover", "state");
const command = (domain: string, service: string) => () => ({ domain, service });

function coverKind(entity: EntityState): Kind | undefined {
  if (entity.attributes.supported_features === undefined && !isAvailable(entity)) return undefined;
  const hasPosition = (featuresOf(entity) & SET_POSITION) !== 0;
  const read = ({ state, attributes }: EntityState): Values => ({
    state: oneOf(COVER, state),
    ...(hasPosition && { position: numberOf(attributes.current_position) }),
  });
  const calls = {
    open: command("cover", "open_cover"),
    close: command("cover", "close_cover"),
    stop: command("cover", "stop_cover"),
  };
  if (!hasPosition) return { type: "homeassistant.Cover@1", read, calls };
  return {
    type: "homeassistant.PositionCover@1",
    read,
    calls,
    isMoving: ({ state }) => state === "opening" || state === "closing",
    plan: ({ position }) => ({
      commands: [
        { domain: "cover", service: "set_cover_position", data: { position: Math.round(position as number) } },
      ],
    }),
  };
}

const THERMOSTAT = "homeassistant.Thermostat";
const MODES = optionsOf(THERMOSTAT, "mode");
const ACTIONS = optionsOf(THERMOSTAT, "action");

/** Thermostats use the unit that Home Assistant has been set up with. */
function climateKind(systemUnit: string): Kind {
  const unitOf = ({ attributes }: EntityState) => attributes.temperature_unit ?? systemUnit;
  return {
    type: `${THERMOSTAT}@1`,
    read: (entity) => {
      const { current_temperature, temperature, hvac_action } = entity.attributes;
      const unit = unitOf(entity);
      return {
        temperature: toCelsius(numberOf(current_temperature), unit),
        target: toCelsius(numberOf(temperature), unit),
        mode: oneOf(MODES, entity.state),
        action: oneOf(ACTIONS, hvac_action),
      };
    },
    plan: ({ mode, target }, entity) => ({
      commands: [
        // First, since a thermostat can have a temperature for each mode.
        ...(mode === undefined ? [] : [{ domain: "climate", service: "set_hvac_mode", data: { hvac_mode: mode } }]),
        ...(target === undefined
          ? []
          : [
              {
                domain: "climate",
                service: "set_temperature",
                data: { temperature: fromCelsius(target as number, unitOf(entity)) },
              },
            ]),
      ],
    }),
  };
}

const fromCelsius = (value: number, unit: unknown) => round(unit === "°F" ? (value * 9) / 5 + 32 : value, 1);

const LOCK_STATES = optionsOf("homeassistant.Lock", "state");
const CAMERA: Kind = { type: "homeassistant.Camera@1", hasPictures: true, read: () => ({}) };

const LOCK: Kind = {
  type: "homeassistant.Lock@1",
  read: ({ state }) => {
    const known = oneOf(LOCK_STATES, state);
    return { state: known, locked: known === null ? null : known === "locked" };
  },
};

const ALARM_STATES = optionsOf("homeassistant.Alarm", "state");
const ALARM: Kind = {
  type: "homeassistant.Alarm@1",
  read: ({ state }) => {
    const known = oneOf(ALARM_STATES, state);
    return { state: known, triggered: known === null ? null : known === "triggered" };
  },
};
