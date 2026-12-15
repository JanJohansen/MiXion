<script setup lang="ts">
// All rules, and a form for a new one that is about every object of a type.
import { useLists } from "@mixion/ui/lists";
import { describeLimits, describeSelection, useRecorder } from "@mixion/ui/recorder";
import { computed, ref, watch } from "vue";
import { isMoment } from "@mixion/ui/recording";
import { portTypeOf } from "@mixion/ui/text";
import { parseLabels, recordablePorts } from "./logic";

const { objects, types } = useLists();
const { isOnline, rules, status, save, remove } = useRecorder();
const problem = ref("");
/** The rule that the form changes, or null for a new one. */
const editing = ref<string | null>(null);

const typeNames = computed(() =>
  [...new Set([...types.value.values()].filter((type) => recordablePorts(type).length > 0).map(({ name }) => name))].sort(),
);
const type = ref("");
const port = ref("");
const labels = ref("");
const keepDays = ref(30);
const minInterval = ref(0);
/** Of all versions of the type. */
const ports = computed(() => [
  ...new Set([...types.value.values()].filter(({ name }) => name === type.value).flatMap(recordablePorts)),
]);
watch(type, () => {
  if (!ports.value.includes(port.value)) port.value = ports.value[0] ?? "";
});

const editedObject = computed(() => (editing.value ? (rules.value[editing.value]?.select.object ?? "") : ""));
function edit(name: string) {
  const { select, ...limits } = rules.value[name]!;
  editing.value = name;
  type.value = select.type.split("@")[0]!;
  port.value = select.port;
  labels.value = Object.entries(select.labels).map(([name, value]) => `${name}: ${value}`).join(", ");
  ({ keepDays: keepDays.value, minInterval: minInterval.value } = limits);
}
function clear() {
  editing.value = null;
  [type.value, port.value, labels.value] = ["", "", ""];
  [keepDays.value, minInterval.value] = [30, 0];
}
async function act(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
const submit = () =>
  act(async () => {
    const before = editing.value && rules.value[editing.value];
    const select = editedObject.value
      ? { ...(before as { select: (typeof rules.value)[string]["select"] }).select }
      : { object: "", type: type.value, port: port.value, labels: parseLabels(labels.value) };
    const limits = { keepDays: keepDays.value, minInterval: minInterval.value || 0 };
    await save(editing.value, { select, ...limits }, `${type.value} ${port.value.split(".")[1]}`);
    clear();
  });
const removeRule = (name: string) =>
  act(async () => {
    await remove(name);
    if (editing.value === name) clear();
  });
/** `name` is with or without a version. */
const hasMoments = (name: string, port: string) => {
  const found = [...types.value.values()].find((type) => (type.id === name || type.name === name) && portTypeOf(type, port));
  return isMoment(port, found && portTypeOf(found, port));
};
const nameOf = (id: string) => objects.value.get(id)?.descriptor.name;
</script>

<template>
  <div class="view">
    <section>
      <h2>Rules</h2>
      <p v-if="Object.keys(rules).length === 0" class="dim">
        Nothing is recorded yet. Make a rule here, or choose “Record…” at a port in the Explorer or in a flow.
      </p>
      <div v-else class="panel">
        <div v-for="(rule, name) in rules" :key="name" class="rule" :data-rule="name">
          <div>
            <b>{{ describeSelection(rule, nameOf) }}</b> <code>{{ rule.select.port }}</code>
            <p class="dim small">
              {{ name }}: {{ describeLimits(rule, hasMoments(rule.select.type || (objects.get(rule.select.object)?.descriptor.type ?? ""), rule.select.port)) }}<template v-if="status[name]">,
                {{ status[name]!.ports === 1 ? "1 port" : `${status[name]!.ports} ports` }}, made by
                {{ status[name]!.createdBy.device }}</template>
            </p>
            <p v-if="status[name]?.problem" class="problem small">{{ status[name]!.problem }}</p>
          </div>
          <div class="chips">
            <button type="button" class="quiet" :disabled="!isOnline" @click="edit(String(name))">Change</button>
            <button type="button" class="quiet" :disabled="!isOnline" @click="removeRule(String(name))">Remove</button>
          </div>
        </div>
      </div>
      <p class="dim small">When a rule is removed, what it has recorded is kept until its time is up.</p>
    </section>

    <section>
      <h2>{{ editing ? `Change ${editing}` : "New rule for a type" }}</h2>
      <form class="panel" @submit.prevent="submit">
        <template v-if="!editedObject">
          <label>
            Type
            <select v-model="type" required>
              <option v-for="name in typeNames" :key="name">{{ name }}</option>
            </select>
          </label>
          <label>
            Port
            <select v-model="port" required>
              <option v-for="name in ports" :key="name">{{ name }}</option>
            </select>
          </label>
          <label>Only with labels <input v-model="labels" type="text" placeholder="room: kitchen" /></label>
        </template>
        <label>Keep for, in days <input v-model.number="keepDays" type="number" min="1" max="36500" required /></label>
        <label v-if="!hasMoments(type, port)">
          At least this many seconds between two values
          <input v-model.number="minInterval" type="number" min="0" max="86400" step="any" />
        </label>
        <div class="chips">
          <button type="submit" class="main" :disabled="!isOnline">{{ editing ? "Save" : "Add rule" }}</button>
          <button v-if="editing" type="button" @click="clear">Cancel</button>
        </div>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      </form>
    </section>
  </div>
</template>

<style scoped>
section {
  display: grid;
  gap: 0.6rem;
}
.rule {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.7rem 1rem;
}
.rule + .rule {
  border-top: 1px solid var(--line);
}
.small {
  font-size: 0.85rem;
}
form {
  display: grid;
  gap: 0.8rem;
  padding: 1rem;
  justify-items: start;
}
label {
  display: grid;
  gap: 0.2rem;
}
select,
input[type="text"] {
  width: min(22rem, 80vw);
}
</style>
