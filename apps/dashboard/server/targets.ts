// What each member of a group should be, from a scene and the two sliders (DESIGN 14.17).

import { isEqual, isStream, type Json, type ResolvedType } from "@mixion/core";

/** By the id of an object and the name of an in. */
export type Values = Record<string, Record<string, Json>>;

export interface Sliders {
  brightness: number;
  colorTemperature: number | null;
}
export const AS_IN_SCENE: Sliders = { brightness: 100, colorTemperature: null };

/** The ins that a scene has: those that can also be read, so that it can be made from how things are. */
export const sceneIns = ({ ins, outs }: ResolvedType): string[] =>
  Object.entries(ins)
    .filter(([name, port]) => !isStream(port) && !port.setting && outs[name]?.type === port.type)
    .map(([name]) => name);

export const isLamp = (type: ResolvedType | undefined): boolean => type?.lineage.includes("Lamp@1") ?? false;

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
      if (typeof values.brightness === "number") target.brightness = Math.max(1, Math.round((values.brightness * brightness) / 100));
      if (colorTemperature !== null && type.ins.colorTemperature) {
        target.colorTemperature = colorTemperature;
        delete target.color; // A lamp has one or the other.
      }
    }
    targets[id] = target;
  }
  return targets;
}

/** Only what is different, so that a slider does not touch anything else. */
export function changesIn(before: Values, after: Values): Values {
  const changes = Object.entries(after).map(([id, values]) => {
    const changed = Object.entries(values).filter(([name, value]) => !isEqual(before[id]?.[name], value));
    return [id, Object.fromEntries(changed)] as const;
  });
  return Object.fromEntries(changes.filter(([, changed]) => Object.keys(changed).length > 0));
}
