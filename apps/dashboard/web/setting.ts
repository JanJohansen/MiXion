// An input that is shown as it really is, and as it was just set until the object has answered.

import type { Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";

/** A lamp that has not answered by then shows what it is, and not what was asked for. */
const ANSWER_MS = 3000;

export function useSetting(about: () => { object: RemoteObject; name: string; hasOut: boolean } | undefined) {
  const given = computed(about);
  const portOf = (kind: "ins" | "outs") =>
    given.value?.object.port(`${kind}.${given.value.name}` as "outs.on") as any;
  const { value: real } = useValue<Json>(() => portOf(given.value?.hasOut ? "outs" : "ins"));
  const pending = shallowRef<{ value: Json } | null>(null);
  const problem = ref("");
  let sending: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const forget = () => {
    clearTimeout(timer);
    pending.value = null;
  };
  onScopeDispose(() => clearTimeout(timer));
  watch(real, (value) => !sending && value === pending.value?.value && forget());

  /** A slider moves faster than values can be sent, so only the newest one waits. */
  function set(value: Json): Promise<void> {
    clearTimeout(timer);
    pending.value = { value };
    return (sending ??= send());
  }
  async function send(): Promise<void> {
    problem.value = "";
    try {
      let sent: { value: Json } | null = null;
      while (pending.value && pending.value !== sent) {
        sent = pending.value;
        await portOf("ins").set(sent.value);
      }
      if (real.value === pending.value?.value) forget();
      else timer = setTimeout(forget, ANSWER_MS);
    } catch (error) {
      problem.value = (error as Error).message;
      forget();
    } finally {
      sending = undefined;
    }
  }
  return { value: computed(() => (pending.value ? pending.value.value : real.value)), problem, set, settled: () => sending ?? Promise.resolve() };
}
