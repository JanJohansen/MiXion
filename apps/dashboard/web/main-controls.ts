// What people use most of an object: a switch, a slider or a list, and something to press. For its own
// tile, and for its line in the tile of a group.

import type { Json, Port, ResolvedType } from "@mixion/core";
import type { ObjectItem } from "@mixion/ui/lists";
import { formatNumber } from "@mixion/ui/text";
import { computed, ref } from "vue";
import { isLamp } from "../shared/scenes";
import { mainPorts } from "../shared/tiles";
import { useSetting } from "./setting";

export type Settable = Port & { min?: number; max?: number; step?: number; options?: string[]; label?: string; unit?: string };

export function useMainControls(about: () => { item: ObjectItem | undefined; type: ResolvedType | undefined }) {
  const item = computed(() => about().item);
  const type = computed(() => about().type);
  const ports = computed(() => (type.value ? mainPorts(type.value) : {}));
  const settingOf = (part: "toggle" | "set") =>
    useSetting(() => {
      const name = ports.value[part];
      if (!name || !item.value) return undefined;
      const hasOut = type.value!.outs[name]?.type === type.value!.ins[name]!.type;
      return { object: item.value.object, name, hasOut };
    });
  const toggle = settingOf("toggle");
  const setting = settingOf("set");
  const setType = computed(() => type.value?.ins[ports.value.set ?? ""] as Settable | undefined);
  const isOn = computed(() => toggle.value.value === true);
  /** For the line below the name, such as "60 %". */
  const state = computed(() => {
    if (ports.value.toggle && !isOn.value) return "Off";
    const { value } = setting.value;
    if (typeof value !== "number") return ports.value.toggle ? "On" : "";
    const { min = 0, max = 0, unit = "" } = setType.value ?? {};
    const parts = max - min >= 100 ? 1 : 10; // Nobody needs tenths of a percent.
    return `${formatNumber(Math.round(value * parts) / parts)} ${unit}`.trim();
  });
  /** The slider of a lamp also turns it on and off (DESIGN 14.16). */
  function setSetting(value: Json): void {
    const isDimmer = isLamp(type.value) && ports.value.toggle === "on" && ports.value.set === "brightness";
    const isLit = !isDimmer || (value as number) > 0;
    // The brightness comes first, so that the lamp does not light up with the old one.
    if (isLit) void setting.set(value);
    if (isDimmer && isLit !== isOn.value) void toggle.set(isLit);
  }

  const pressProblem = ref("");
  async function press() {
    pressProblem.value = "";
    const call = item.value!.object.port(`calls.${ports.value.press}` as never) as unknown as (args: object) => Promise<unknown>;
    await Promise.resolve(call({})).catch((error: Error) => (pressProblem.value = error.message));
  }
  /** How it is, or what was just asked for, by the names of the inputs. */
  const now = (): Record<string, Json> => {
    const { toggle: on, set } = ports.value;
    return { ...(on && { [on]: toggle.value.value }), ...(set && { [set]: setting.value.value }) };
  };
  return {
    ports,
    isOn,
    state,
    setToggle: toggle.set,
    setType,
    setting: setting.value,
    setSetting,
    press,
    now,
    /** When everything has been sent. */
    settled: () => Promise.all([toggle.settled(), setting.settled()]),
    problem: computed(() => pressProblem.value || toggle.problem.value || setting.problem.value),
  };
}
