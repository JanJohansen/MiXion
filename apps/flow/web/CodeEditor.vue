<script setup lang="ts">
// Makes or changes a function block or a script: its name, its ports and its code.
import type { Json } from "@mixion/core";
import { computed, onMounted, ref, useTemplateRef } from "vue";
import {
  carryingPortsOfRows,
  carryingRowsOf,
  newScriptName,
  NOTHING,
  OTHER,
  PORT_KINDS,
  type PortRow,
  portsOfRows,
  rowsOf,
} from "./logic";
import { codeOf, useStore } from "./store";

const props = defineProps<{
  kind: "function" | "script";
  /** The type to change, such as "function.Sum@1". Without it, this makes a new one. */
  type?: string | undefined;
}>();
const emit = defineEmits<{ close: []; saved: [saved: { type: string; name: string }] }>();

const { functions } = useStore();
const isScript = props.kind === "script";
const before = props.type ? codeOf(functions, props.type) : undefined;
/** The name of the function block, or of the script's node. */
const name = ref(before?.name ?? "");
const title = before && !isScript ? before.name : `${before ? "Change" : "New"} ${props.kind}`;

const EXAMPLE = {
  function: { ins: { input: "number" }, outs: { output: "number" }, code: "return { output: ins.input * 2 };" },
  script: {
    ins: { input: "boolean" },
    outs: { output: "boolean" },
    code: `// Follows the in, but waits 5 seconds before it switches off.
let timer;
ins.input.onChange((isOn) => {
  clearTimeout(timer);
  if (isOn) outs.output.set(true);
  else timer = setTimeout(() => outs.output.set(false), 5000);
});`,
  },
}[props.kind];
const first = { events: {}, calls: {}, ...(before ?? EXAMPLE) };
const ins = ref<PortRow[]>(rowsOf(first.ins));
const outs = ref<PortRow[]>(rowsOf(first.outs));
const events = ref<PortRow[]>(carryingRowsOf(first.events, "data"));
const calls = ref<PortRow[]>(carryingRowsOf(first.calls, "args"));
const code = ref(first.code);

const CARRIED_KINDS = { [NOTHING]: "no value", ...PORT_KINDS };
const sides = [
  { title: "Ins", one: "in", add: "Add an in", rows: ins, kinds: PORT_KINDS, kind: "number" },
  { title: "Outs", one: "out", add: "Add an out", rows: outs, kinds: PORT_KINDS, kind: "number" },
  ...(isScript
    ? [
        { title: "Calls", one: "call", add: "Add a call", rows: calls, kinds: CARRIED_KINDS, kind: NOTHING },
        { title: "Events", one: "event", add: "Add an event", rows: events, kinds: CARRIED_KINDS, kind: NOTHING },
      ]
    : []),
];

const dialog = useTemplateRef("dialog");
onMounted(() => dialog.value!.showModal());

const contents = () => JSON.stringify([name.value, ins.value, outs.value, events.value, calls.value, code.value]);
const unchanged = contents();
const isChanged = computed(() => contents() !== unchanged);
function cancel(event: Event) {
  if (isChanged.value && !confirm("Close without saving?")) event.preventDefault();
  else emit("close");
}

const problem = ref("");
const isBusy = ref(false);
async function run(action: () => Promise<unknown>) {
  problem.value = "";
  isBusy.value = true;
  try {
    await action();
    emit("close");
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isBusy.value = false;
  }
}

function valid(ports: Record<string, Json> | string): Record<string, Json> {
  if (typeof ports === "string") throw new Error(ports);
  return ports;
}
const save = () =>
  run(async () => {
    const { save, saveScript } = functions.object.value!.calls;
    const content = { ins: valid(portsOfRows(ins.value)), outs: valid(portsOfRows(outs.value)), code: code.value };
    if (!isScript) {
      await save({ name: name.value.trim(), ...content });
      return;
    }
    const isTaken = (key: string) => Object.hasOwn(functions.scripts.value, key);
    const { type } = await saveScript({
      name: before?.name ?? newScriptName(name.value, isTaken),
      ...content,
      events: valid(carryingPortsOfRows(events.value, "data")),
      calls: valid(carryingPortsOfRows(calls.value, "args")),
    });
    emit("saved", { type, name: name.value.trim() });
  });
function remove() {
  if (!confirm(`Remove the function ${name.value}? This cannot be undone.`)) return;
  void run(() => functions.object.value!.calls.remove({ name: name.value }));
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="code-title" @cancel.self="cancel" @close="emit('close')">
    <form @submit.prevent="save">
      <h2 id="code-title">{{ title }}</h2>
      <label v-if="!before && isScript" class="name">
        Name of the node
        <input v-model="name" type="text" required maxlength="40" placeholder="Hall light" autofocus />
      </label>
      <label v-else-if="!before" class="name">
        Name
        <input v-model="name" type="text" required pattern="[A-Z][A-Za-z0-9]*" placeholder="Average" autofocus />
        <small class="dim">It starts with a capital letter, and has only letters and digits.</small>
      </label>
      <div class="ports">
        <fieldset v-for="{ title, one, add, rows, kinds, kind } in sides" :key="title">
          <legend>{{ title }}</legend>
          <div v-for="(row, index) in rows.value" :key="index" class="row">
            <input v-model="row.name" type="text" :aria-label="`Name of ${one} ${index + 1}`" />
            <select v-model="row.kind" :aria-label="`Type of ${one} ${index + 1}`">
              <option v-for="(label, value) in kinds" :key="value" :value="value">{{ label }}</option>
              <option v-if="row.def !== undefined" :value="OTHER">as it was</option>
            </select>
            <button type="button" class="quiet" :aria-label="`Remove ${one} ${row.name}`" @click="rows.value.splice(index, 1)">
              ×
            </button>
          </div>
          <button type="button" @click="rows.value.push({ name: '', kind })">{{ add }}</button>
        </fieldset>
      </div>
      <label class="code">
        Code (TypeScript)
        <textarea v-model="code" rows="12" spellcheck="false" autocapitalize="off" wrap="off" />
        <small v-if="!isScript" class="dim">
          It runs each time an in has changed. Read them as <code>ins.name</code>, and return the outs. If an in that it
          reads has no value, the outs have none either.
        </small>
      </label>
      <details v-if="isScript" class="dim">
        <summary>The code runs once, when the node starts. What it can use</summary>
        <ul>
          <li><code>ins.name.value</code>, and <code>ins.name.onChange((value) =&gt; …)</code></li>
          <li><code>outs.name.set(value)</code></li>
          <li><code>calls.name.handle(({ value }) =&gt; …)</code></li>
          <li><code>events.name.emit({ value })</code>, or <code>emit()</code> without a value</li>
          <li>
            <code>setTimeout</code> and <code>setInterval</code>, which end together with the node, and
            <code>onStop(() =&gt; …)</code> to end anything else
          </li>
        </ul>
      </details>
      <p class="dim">
        The code can do everything that the flow server can, so only use code that you trust.
        {{ isScript ? "The flow uses a change after it has" : "Flows use a change after they have" }} been deployed.
      </p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <footer>
        <button v-if="before && !isScript" type="button" class="quiet" :disabled="isBusy" @click="remove">Remove</button>
        <span />
        <button type="button" @click="cancel">Cancel</button>
        <button type="submit" class="main" :disabled="isBusy || (!!before && !isChanged)">Save</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
dialog {
  width: min(46rem, calc(100vw - 2rem));
  padding: 1.2rem;
  color: inherit;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 0.7rem;
}
dialog::backdrop {
  background: rgb(0 0 0 / 45%);
}
form,
label,
fieldset {
  display: grid;
  gap: 0.4rem;
}
form {
  gap: 1rem;
}
.ports {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
  gap: 1rem;
}
fieldset {
  align-content: start;
  justify-items: start;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 0.3rem;
  padding: 0;
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 0.4rem;
  width: 100%;
}
textarea {
  width: 100%;
  font-family: ui-monospace, "Cascadia Code", monospace;
  font-size: 0.88rem;
  tab-size: 2;
  resize: vertical;
}
details ul {
  margin: 0.4rem 0 0;
  padding-left: 1.2rem;
}
footer {
  display: flex;
  gap: 0.5rem;
}
footer span {
  flex: 1;
}
</style>
