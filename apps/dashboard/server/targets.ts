// What each member of a group should be, from a scene and the two sliders (DESIGN 14.17).

import { isEqual, type Json, type ResolvedType } from "@mixion/core";
import { isLamp, sceneIns } from "../shared/scenes";

/** By the id of an object and the name of an input. */
export type Values = Record<string, Record<string, Json>>;

export interface Sliders {
  brightness: number;
  colorTemperature: number | null;
}
export const AS_IN_SCENE: Sliders = { brightness: 100, colorTemperature: null };

export function targetsOf(base: Values, { brightness, colorTemperature }: Sliders, typeOf: (id: string) => ResolvedType | undefined): Values {
  const targets: Values = {};
  for (const [id, values] of Object.entries(base)) {
    const type = typeOf(id);
    if (!type) continue; // It has gone.
    // To set the brightness of a lamp that should be off would turn some of them on.
    if (isLamp(type) && (values.on === false || (values.on === true && brightness === 0))) {
      targets[id] = { on: false };
      continue;
    }
    const target = { ...values };
    if (isLamp(type) && values.on === true) {
      if (typeof values.brightness === "number" && values.brightness > 0) target.brightness = Math.min(100, Math.max(1, Math.round((values.brightness * brightness) / 100)));
      if (colorTemperature !== null && type.ins.colorTemperature) {
        target.colorTemperature = colorTemperature;
        delete target.color; // A lamp has one or the other.
      }
    }
    targets[id] = target;
  }
  return targets;
}

/**
 * What the sliders go on from when somebody has changed one member by itself. With the slider at half,
 * a lamp at 40 counts as 80, and it can be more than 100.
 */
export function adjustedTo(before: Values[string], now: Values[string], { brightness }: Sliders, type: ResolvedType): Values[string] {
  // A lamp that is off tells the brightness 0, which is not what it will be.
  const isKnown = (name: string) => now[name] !== undefined && now[name] !== null && !(isLamp(type) && name === "brightness" && now[name] === 0);
  const known = sceneIns(type).filter(isKnown);
  const next = { ...before, ...Object.fromEntries(known.map((name) => [name, now[name]!])) };
  if (isLamp(type) && typeof now.brightness === "number" && now.brightness > 0 && brightness > 0) next.brightness = (now.brightness * 100) / brightness;
  return next;
}

/** Only what is different, so that a slider does not touch anything else. */
export function changesIn(before: Values, after: Values): Values {
  const changes = Object.entries(after).map(([id, values]) => {
    const changed = Object.entries(values).filter(([name, value]) => !isEqual(before[id]?.[name], value));
    return [id, Object.fromEntries(changed)] as const;
  });
  return Object.fromEntries(changes.filter(([, changed]) => Object.keys(changed).length > 0));
}
