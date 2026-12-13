// The Recorder, for components that show or change what it records.

import type { Descriptor } from "@mixion/core";
import type { DefinitionOf, RemoteObject, ValueOf } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed } from "vue";
import { useLists } from "./lists";
import { readRules, RECORDER_TYPE, type Rule, rulesFor } from "./recording";
import { newId } from "./text";

type RecorderType = DefinitionOf<typeof RECORDER_TYPE>;

export function useRecorder() {
  const { objects } = useLists();
  const item = computed(() => {
    const all = [...objects.value.values()].filter(({ descriptor }) => descriptor.lineage.includes(RECORDER_TYPE));
    return all.find(({ descriptor }) => descriptor.online) ?? all[0];
  });
  const recorder = computed(() => item.value?.object as unknown as RemoteObject<RecorderType> | undefined);
  const { value: stored } = useValue(() => recorder.value?.ins.rules);
  const { value: status } = useValue<ValueOf<RecorderType["outs"]["rules"]>>(() => recorder.value?.outs.rules);
  const { value: size } = useValue<number>(() => recorder.value?.outs.size);
  const { value: ports } = useValue<number>(() => recorder.value?.outs.ports);
  const rules = computed(() => readRules(stored.value));

  const save = async (name: string | null, rule: Rule, title: string): Promise<void> => {
    const key = name ?? newId(title, (id) => Object.hasOwn(rules.value, id), "rule");
    const isNew = !Object.hasOwn(rules.value, key);
    // A patch would mix the labels of the old rule with those of the new one.
    const change = isNew ? rule : { ...rule, select: { ...rule.select, labels: withRemoved(rules.value[key]!, rule) } };
    await recorder.value!.ins.rules.patch({ [key]: change });
  };
  return {
    recorder,
    isOnline: computed(() => item.value?.descriptor.online ?? false),
    rules,
    status: computed(() => status.value ?? {}),
    size,
    ports,
    save,
    remove: (name: string) => recorder.value!.ins.rules.patch({ [name]: null }),
    forget: (object: string, port: string) => recorder.value!.calls.forget({ object, port }),
    /** The rules that select a port, and the one that is only about this port. */
    about: (object: Descriptor, port: string) => {
      const found = rulesFor(rules.value, object, port);
      return { found, own: found?.names.find((name) => rules.value[name]!.select.object) ?? null };
    },
  };
}

const withRemoved = (before: Rule, after: Rule) => ({
  ...Object.fromEntries(Object.keys(before.select.labels).map((name) => [name, null])),
  ...after.select.labels,
});

/** "every Lamp with room: hall", or the name of an object. */
export function describeSelection({ select }: Rule, nameOf: (object: string) => string | undefined): string {
  if (select.object) return nameOf(select.object) ?? select.object;
  const labels = Object.entries(select.labels).map(([name, value]) => `${name}: ${value}`);
  return `every ${select.type}${labels.length > 0 ? ` with ${labels.join(", ")}` : ""}`;
}

export function describeLimits({ minInterval, keepDays }: Pick<Rule, "minInterval" | "keepDays">, isEvent: boolean): string {
  const days = keepDays === 1 ? "1 day" : `${keepDays} days`;
  if (isEvent || minInterval === 0) return `kept for ${days}`;
  return `kept for ${days}, at most one value each ${minInterval === 1 ? "second" : `${minInterval} seconds`}`;
}
