<script setup lang="ts">
// Makes or changes a function block: its name, its ports and its code.
import type { Json } from "@mixion/core";
import { computed, onMounted, ref, useTemplateRef } from "vue";
import { kindOf, OTHER, PORT_KINDS, type PortRow, portsOfRows, rowsOf } from "./logic";
import { useStore } from "./store";

/** Without a name, it makes a new one. */
const props = defineProps<{ name: string }>();
const emit = defineEmits<{ close: [] }>();

const { functions } = useStore();
const before = functions.list.value[props.name];
const name = ref(props.name);
const ins = ref<PortRow[]>(before ? rowsOf(before.ins) : [{ name: "input", kind: "number" }]);
const outs = ref<PortRow[]>(before ? rowsOf(before.outs) : [{ name: "output", kind: "number" }]);
const code = ref(before?.code ?? "return { output: ins.input * 2 };");
const sides = [
  { title: "Ins", one: "in", rows: ins },
  { title: "Outs", one: "out", rows: outs },
];

const dialog = useTemplateRef("dialog");
onMounted(() => dialog.value!.showModal());

const contents = () => JSON.stringify([name.value, ins.value, outs.value, code.value]);
const first = contents();
const isChanged = computed(() => contents() !== first);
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
const save = () =>
  run(async () => {
    const [given, returned] = [ins, outs].map(({ value }) => portsOfRows(value));
    for (const ports of [given, returned]) if (typeof ports === "string") throw new Error(ports);
    await functions.object.value!.calls.save({
      name: name.value.trim(),
      ins: given as Record<string, Json>,
      outs: returned as Record<string, Json>,
      code: code.value,
    });
  });
function remove() {
  if (!confirm(`Remove the function ${props.name}? This cannot be undone.`)) return;
  void run(() => functions.object.value!.calls.remove({ name: props.name }));
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="function-title" @cancel.self="cancel" @close="emit('close')">
    <form @submit.prevent="save">
      <h2 id="function-title">{{ props.name || "New function" }}</h2>
      <label v-if="!props.name" class="name">
        Name
        <input v-model="name" type="text" required pattern="[A-Z][A-Za-z0-9]*" placeholder="Average" autofocus />
        <small class="dim">It starts with a capital letter, and has only letters and digits.</small>
      </label>
      <div class="ports">
        <fieldset v-for="{ title, one, rows } in sides" :key="title">
          <legend>{{ title }}</legend>
          <div v-for="(row, index) in rows.value" :key="index" class="row">
            <input v-model="row.name" type="text" :aria-label="`Name of ${one} ${index + 1}`" />
            <select v-model="row.kind" :aria-label="`Type of ${one} ${index + 1}`">
              <option v-for="(label, kind) in PORT_KINDS" :key="kind" :value="kind">{{ label }}</option>
              <option v-if="row.def && kindOf(row.def) === OTHER" :value="OTHER">as it was</option>
            </select>
            <button type="button" class="quiet" :aria-label="`Remove ${one} ${row.name}`" @click="rows.value.splice(index, 1)">
              ×
            </button>
          </div>
          <button type="button" @click="rows.value.push({ name: '', kind: 'number' })">Add an {{ one }}</button>
        </fieldset>
      </div>
      <label class="code">
        Code (TypeScript)
        <textarea v-model="code" rows="12" spellcheck="false" autocapitalize="off" wrap="off" />
        <small class="dim">
          It runs each time an in has changed. Read them as <code>ins.name</code>, and return the outs. If an in that it
          reads has no value, the outs have none either.
        </small>
      </label>
      <p class="dim">
        The code can do everything that the flow server can, so only use code that you trust. Flows use a change after they
        have been deployed.
      </p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <footer>
        <button v-if="props.name" type="button" class="quiet" :disabled="isBusy" @click="remove">Remove</button>
        <span />
        <button type="button" @click="cancel">Cancel</button>
        <button type="submit" class="main" :disabled="isBusy || (!!props.name && !isChanged)">Save</button>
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
footer {
  display: flex;
  gap: 0.5rem;
}
footer span {
  flex: 1;
}
</style>
