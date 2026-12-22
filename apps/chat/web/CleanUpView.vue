<script setup lang="ts">
// How long sessions are kept, and removing many at once (DESIGN 14.7).
import { useHub, useValue } from "@mixion/sdk/vue";
import { newId } from "@mixion/ui/text";
import { computed, ref } from "vue";
import { findFitting, type Select, type SessionInfo } from "../shared/select";
import { useChat } from "./store";

const { manager, isOnline, objects } = useChat();
const hub = useHub();
const { value: sessions } = useValue(() => manager.value?.outs.sessions);
const { value: keepDays } = useValue(() => manager.value?.ins.keepDays);
const { value: rules } = useValue(() => manager.value?.ins.rules);
const all = computed(() => (sessions.value ?? {}) as Record<string, SessionInfo>);

const select = ref({ startedBy: "", node: "", agent: "", model: "" });
/** Only what has been chosen. */
const chosen = computed(
  () => Object.fromEntries(Object.entries(select.value).filter(([, value]) => value)) as Select,
);
const unusedDays = ref(0);
const fitting = computed(() =>
  findFitting(all.value, { select: chosen.value, unusedDays: unusedDays.value, now: hub.now() }),
);
const nameOf = (id: string) => objects.value.get(id)?.descriptor.name ?? id;

/** What there is to choose from: what the sessions have. */
const FIELDS = { agent: "Agent", model: "Model", node: "Node in a flow" } as const;
const options = computed(() => {
  const found = { agent: new Map<string, string>(), model: new Map<string, string>(), node: new Map<string, string>() };
  for (const { agent, agentName, node, provider, model } of Object.values(all.value)) {
    if (agent) found.agent.set(agent, agentName || agent);
    if (node) found.node.set(node, nameOf(node));
    if (provider) found.model.set(provider, nameOf(provider));
    if (model) found.model.set(model, model);
  }
  return found;
});

const problem = ref("");
async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
const countText = (count: number) => (count === 1 ? "1 session" : `${count} sessions`);
function remove() {
  if (!confirm(`Remove ${countText(fitting.value.length)}? They cannot be brought back.`)) return;
  void attempt(() => manager.value!.calls.remove({ select: chosen.value, unusedDays: unusedDays.value }));
}

const ruleDays = ref(7);
const addRule = () =>
  attempt(() => {
    const key = newId(describe(chosen.value), (id) => Object.hasOwn(rules.value ?? {}, id), "rule");
    return manager.value!.ins.rules.patch({ [key]: { select: chosen.value, keepDays: ruleDays.value } });
  });
const removeRule = (key: string) => attempt(() => manager.value!.ins.rules.patch({ [key]: null }));

function describe({ startedBy, agent, model, node, harnessType }: Select): string {
  const parts = [
    startedBy && (startedBy === "flow" ? "started by flows" : "started by people"),
    agent && `with ${nameOf(agent)}`,
    model && `using ${nameOf(model)}`,
    node && `from ${nameOf(node)}`,
    harnessType && `using ${harnessType}`,
  ];
  return parts.filter(Boolean).join(", ") || "of any kind";
}
const daysText = (days: number) => (days === 0 ? "for ever" : days === 1 ? "for 1 day" : `for ${days} days`);
const numberIn = (event: Event) =>
  Math.max(0, Math.round(Number((event.target as HTMLInputElement).value) || 0));
</script>

<template>
  <article class="page">
    <h1>Clean up</h1>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <section class="panel">
      <h2>By itself</h2>
      <label class="line">
        Remove sessions that have not been used for
        <input
          type="number"
          min="0"
          :value="keepDays ?? 30"
          :disabled="!isOnline"
          @change="attempt(() => manager!.ins.keepDays.set(numberIn($event)))"
        />
        days. With 0, they are kept for ever.
      </label>
      <ul v-if="Object.keys(rules ?? {}).length > 0">
        <li v-for="(rule, key) in rules ?? {}" :key="key">
          Those {{ describe(rule.select ?? {}) }} are kept {{ daysText(rule.keepDays)
          }}{{ rule.keepLast ? `, and the ${rule.keepLast} newest always` : "" }}.
          <button type="button" class="quiet" :disabled="!isOnline" @click="removeRule(String(key))">Remove</button>
        </li>
      </ul>
      <p class="dim">
        If several rules fit, the longest time is used. A session can have a time of its own, which is used instead and is chosen in the session.
      </p>
    </section>

    <section class="panel">
      <h2>Choose some of them</h2>
      <div class="fields">
        <label>
          Started by
          <select v-model="select.startedBy">
            <option value="">anybody</option>
            <option value="person">people</option>
            <option value="flow">flows</option>
          </select>
        </label>
        <label v-for="(label, field) in FIELDS" :key="field">
          {{ label }}
          <select v-model="select[field]">
            <option value="">any</option>
            <option v-for="[value, text] in options[field]" :key="value" :value="value">{{ text }}</option>
          </select>
        </label>
        <label>
          Not used for days
          <input type="number" min="0" :value="unusedDays" @input="unusedDays = numberIn($event)" />
        </label>
      </div>
      <div>
        <button type="button" class="main" :disabled="!isOnline || fitting.length === 0" @click="remove">
          Remove {{ countText(fitting.length) }}
        </button>
      </div>
      <div v-if="Object.keys(chosen).length > 0" class="line">
        <label class="line">
          Or make a rule: from now on, keep those {{ describe(chosen) }} for
          <input type="number" min="0" :value="ruleDays" @input="ruleDays = numberIn($event)" />
          days.
        </label>
        <button type="button" :disabled="!isOnline" @click="addRule">Add the rule</button>
      </div>
    </section>
  </article>
</template>

<style scoped>
.page {
  display: grid;
  gap: 1.2rem;
  max-width: 52rem;
  padding: 1.5rem 2rem 4rem;
}
.panel {
  display: grid;
  gap: 0.9rem;
  padding: 1rem 1.2rem;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
input[type="number"] {
  width: 5.5rem;
}
ul {
  margin: 0;
  padding-left: 1.2rem;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: 0.8rem;
}
.fields label {
  display: grid;
  gap: 0.25rem;
}
</style>
