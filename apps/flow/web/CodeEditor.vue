<script setup lang="ts">
// Makes or changes a function or a script: its name, its ports and its code.
import { CALL_SECONDS, type Json, MOST_CALL_SECONDS } from "@mixion/core";
import { computed, ref } from "vue";
import type { CodeKind } from "./files";
import FormDialog from "@mixion/ui/FormDialog.vue";
import IconPicker from "@mixion/ui/IconPicker.vue";
import {
  type GroupRow,
  groupRowsOf,
  OTHER,
  PORT_KINDS,
  type PortRow,
  portsOfGroups,
  portsOfRows,
  rowsOf,
  splitType,
} from "./logic";
import { codeOf, useStore } from "./store";

const props = defineProps<{
  kind: CodeKind;
  /** The type to change, such as "function.Sum@1". Without it, this makes a new one. */
  type?: string | undefined;
  /** Opened from a node, which then gets the new version. */
  isFromNode?: boolean;
}>();
const emit = defineEmits<{ close: []; saved: [saved: { type: string; name: string; isEverywhere: boolean }] }>();

const { functions, hasIcons } = useStore();
const isScript = props.kind === "script";
const before = props.type ? codeOf(functions, props.type) : undefined;
const name = ref(before?.name ?? "");
const isEverywhere = ref(false);
const version = props.type ? splitType(props.type).version : 0;
const newest = Math.max(
  version,
  ...Object.values({ ...functions.list.value, ...functions.scripts.value })
    .map(({ type }) => splitType(type))
    .filter((type) => props.type && type.name === splitType(props.type).name)
    .map((type) => type.version),
);

const EXAMPLE = {
  function: { ins: { input: "number" }, outs: { output: "number" }, code: "return { output: ins.input * 2 };" },
  script: {
    ins: { input: "boolean" },
    outs: { output: "boolean" },
    code: `// Follows the input, but waits 5 seconds before it switches off.
let timer;
ins.input.onChange((isOn) => {
  clearTimeout(timer);
  if (isOn) outs.output.set(true);
  else timer = setTimeout(() => outs.output.set(false), 5000);
});`,
  },
}[props.kind];
const first = { events: {}, calls: {}, callers: {}, ...(before ?? EXAMPLE) };
const ins = ref<PortRow[]>(rowsOf(first.ins));
const outs = ref<PortRow[]>(rowsOf(first.outs));
const calls = ref<GroupRow[]>(groupRowsOf(first.calls, "args"));
const callers = ref<GroupRow[]>(groupRowsOf(first.callers, "args"));
const events = ref<GroupRow[]>(groupRowsOf(first.events, "data"));
const code = ref(first.code);
const PLAIN = isScript ? "code" : "function";
const icon = ref(before?.icon ?? PLAIN);

const sides = [
  { title: "Inputs", one: "input", add: "Add an input", rows: ins },
  { title: "Outputs", one: "output", add: "Add an output", rows: outs },
];
/** Only a call has a time limit, since the one that is called decides how long it may take (DESIGN 4.1). */
const groups = [
  { title: "Calls", one: "call", add: "Add a call", rows: calls, value: "argument", hasResult: true, hasSeconds: true },
  { title: "Events", one: "event", add: "Add an event", rows: events, value: "value", hasResult: false, hasSeconds: false },
  { title: "Call outputs", one: "call output", add: "Add a call output", rows: callers, value: "argument", hasResult: true, hasSeconds: false },
];
const partsOf = (group: GroupRow, value: string, hasResult: boolean) => [
  { one: value, rows: group.values },
  ...(hasResult ? [{ one: "result", rows: group.results }] : []),
];
const withArticle = (word: string) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
const newRow = (): PortRow => ({ name: "", kind: "number" });

const contents = () => JSON.stringify([name.value, ins.value, outs.value, events.value, calls.value, callers.value, code.value, icon.value]);
const unchanged = contents();
const isChanged = computed(() => contents() !== unchanged);
const mayClose = () => !isChanged.value || confirm("Close without saving?");

function valid(ports: Record<string, Json> | string): Record<string, Json> {
  if (typeof ports === "string") throw new Error(ports);
  return ports;
}
async function save() {
  const { save, saveScript } = functions.object.value!.calls;
  const content = {
    name: name.value.trim(),
    ins: valid(portsOfRows(ins.value)),
    outs: valid(portsOfRows(outs.value)),
    code: code.value,
    ...(hasIcons.value && (before?.icon || icon.value !== PLAIN) && { icon: icon.value }),
  };
  const others = () => ({
    events: valid(portsOfGroups(events.value, "data")),
    calls: valid(portsOfGroups(calls.value, "args")),
    callers: valid(portsOfGroups(callers.value, "args")),
  });
  const { type } = await (isScript ? saveScript({ ...content, ...others() }) : save(content));
  emit("saved", { type, name: content.name, isEverywhere: isEverywhere.value });
}
async function remove() {
  if (!confirm(`Remove ${name.value}? This cannot be undone.`)) throw new Error("It was not removed");
  await functions.object.value!.calls.remove({ name: name.value });
}
</script>

<template>
  <FormDialog
    :title="before ? `${name} v${version}` : `New ${kind}`"
    button="Save"
    :is-disabled="!!before && !isChanged"
    :may-close
    :submit="save"
    @close="emit('close')"
  >
    <p v-if="before && version < newest" class="warn">
      This is version {{ version }}, and the newest is {{ newest }}. If you save it, it becomes version
      {{ newest + 1 }}, without what was changed in between.
    </p>
    <label v-if="!before" class="name">
      Name
      <input v-model="name" type="text" required pattern="[A-Z][A-Za-z0-9]*" placeholder="Average" autofocus />
      <small class="dim">It starts with a capital letter, and has only letters and digits.</small>
    </label>
    <div v-if="hasIcons" class="name">
      Icon
      <IconPicker v-model="icon" />
    </div>
    <div class="ports">
      <fieldset v-for="{ title, one, add, rows } in sides" :key="title">
        <legend>{{ title }}</legend>
        <div v-for="(row, index) in rows.value" :key="index" class="row">
          <input v-model="row.name" type="text" :aria-label="`Name of ${one} ${index + 1}`" />
          <select v-model="row.kind" :aria-label="`Type of ${one} ${index + 1}`">
            <option v-for="(label, value) in PORT_KINDS" :key="value" :value="value">{{ label }}</option>
            <option v-if="row.def !== undefined" :value="OTHER">as it was</option>
          </select>
          <button type="button" class="quiet" :aria-label="`Remove ${one} ${row.name}`" @click="rows.value.splice(index, 1)">
            ×
          </button>
          <input v-model="row.description" type="text" class="about" placeholder="What it is for" :aria-label="`What ${one} ${index + 1} is for`" />
        </div>
        <button type="button" @click="rows.value.push(newRow())">{{ add }}</button>
      </fieldset>
      <template v-if="isScript">
        <fieldset v-for="{ title, one, add, rows, value, hasResult, hasSeconds } in groups" :key="title">
          <legend>{{ title }}</legend>
          <div v-for="(group, index) in rows.value" :key="index" class="group">
            <div class="row head">
              <input v-model="group.name" type="text" :aria-label="`Name of ${one} ${index + 1}`" />
              <button
                type="button"
                class="quiet"
                :aria-label="`Remove ${one} ${group.name}`"
                @click="rows.value.splice(index, 1)"
              >
                ×
              </button>
              <input v-model="group.description" type="text" class="about" placeholder="What it is for" :aria-label="`What ${one} ${index + 1} is for`" />
            </div>
            <template v-for="part in partsOf(group, value, hasResult)" :key="part.one">
              <small v-if="hasResult && part.rows.length > 0" class="dim part">{{ part.one === "result" ? "Results" : "Arguments" }}</small>
              <div v-for="(row, place) in part.rows" :key="place" class="row value">
                <input v-model="row.name" type="text" :aria-label="`Name of ${part.one} ${place + 1} of ${one} ${index + 1}`" />
                <select v-model="row.kind" :aria-label="`Type of ${part.one} ${place + 1} of ${one} ${index + 1}`">
                  <option v-for="(label, kind) in PORT_KINDS" :key="kind" :value="kind">{{ label }}</option>
                  <option v-if="row.def !== undefined" :value="OTHER">as it was</option>
                </select>
                <button
                  type="button"
                  class="quiet"
                  :aria-label="`Remove ${part.one} ${row.name}`"
                  @click="part.rows.splice(place, 1)"
                >
                  ×
                </button>
              </div>
            </template>
            <div class="more">
              <button v-for="part in partsOf(group, value, hasResult)" :key="part.one" type="button" class="quiet" @click="part.rows.push(newRow())">
                Add {{ withArticle(part.one) }}
              </button>
              <label v-if="hasSeconds" title="Whoever makes the call gets an error after this time. Without a number, it is 30 seconds">
                Time limit
                <input v-model.number="group.seconds" type="number" min="1" :max="MOST_CALL_SECONDS" step="any" :placeholder="`${CALL_SECONDS}`" :aria-label="`Time limit of ${one} ${index + 1}, in seconds`" />
                s
              </label>
            </div>
          </div>
          <button type="button" @click="rows.value.push({ name: '', values: [], results: [], others: {} })">{{ add }}</button>
        </fieldset>
      </template>
    </div>
    <label class="code">
      Code (TypeScript)
      <textarea v-model="code" rows="12" spellcheck="false" autocapitalize="off" wrap="off" />
      <small v-if="!isScript" class="dim">
        It runs each time an input has changed. Read them as <code>ins.name</code>, and return the outputs. If an input that it reads
        has no value, the outputs have none either.
      </small>
    </label>
    <details v-if="isScript" class="dim">
      <summary>The code runs once, when the node starts. What it can use</summary>
      <ul>
        <li><code>ins.name.value</code>, and <code>ins.name.onChange((value) =&gt; …)</code></li>
        <li><code>outs.name.set(value)</code></li>
        <li>
          <code>calls.name.handle(({ level, seconds }) =&gt; …)</code>, with the names of its arguments. The function can be
          <code>async</code>, and returns the results, such as <code>return { text }</code>
        </li>
        <li><code>events.name.emit({ level, seconds })</code>, or <code>emit()</code> without values</li>
        <li>
          <code>const { text } = await callers.name({ level })</code>, which makes the call that the call output is linked to. It fails
          without a link
        </li>
        <li>
          <code>setTimeout</code> and <code>setInterval</code>, which end together with the node, and
          <code>onStop(() =&gt; …)</code> to end anything else
        </li>
      </ul>
    </details>
    <label v-if="before">
      <input v-model="isEverywhere" type="checkbox" /> Update all nodes with {{ name }}, in all flows
      <small class="dim">
        {{ isFromNode ? "Otherwise, only this node gets the new version." : "Otherwise, they keep the version that they have." }}
      </small>
    </label>
    <p class="dim">
      The code can do everything that the flow server can, so only use code that you trust. Flows use a change after they
      have been deployed.
    </p>
    <template #other="{ run, isBusy }">
      <button v-if="before" type="button" class="quiet" :disabled="isBusy" @click="run(remove)">Remove</button>
    </template>
  </FormDialog>
</template>

<style scoped>
.name,
.code,
fieldset {
  display: grid;
  gap: 0.4rem;
}
.warn {
  color: var(--warn);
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
.group {
  display: grid;
  gap: 0.3rem;
  width: 100%;
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 0.4rem;
  width: 100%;
}
.head {
  grid-template-columns: minmax(0, 1fr) auto;
}
.part {
  padding-left: 1.2rem;
}
.more {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: center;
  padding-left: 1.2rem;
  font-size: 0.85rem;
}
.more input {
  width: 5rem;
}
.about {
  grid-column: 1 / -1;
  margin-bottom: 0.3rem;
  font-size: 0.85rem;
}
.value {
  padding-left: 1.2rem;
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
</style>
