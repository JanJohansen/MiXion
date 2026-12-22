<script setup lang="ts">
// A function or a script that an agent has written. It can do everything that the flow server can, so
// it is this person who saves it, with their own permission, and not the agent (DESIGN 11.10).
import { type Json, parsePortType, type Port } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { describeType, initialValue } from "@mixion/ui/text";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed, shallowRef } from "vue";
import type { Request } from "./logic";
import { useChat } from "./store";

const { request, isSending } = defineProps<{ request: Request; isSending: boolean }>();
const emit = defineEmits<{ answer: [type: string] }>();

interface Code {
  kind: "function" | "script";
  name: string;
  ins: Record<string, Json>;
  outs: Record<string, Json>;
  events: Record<string, Json>;
  calls: Record<string, Json>;
  callers?: Record<string, Json>;
  code: string;
}
const written = computed(() => request.code as unknown as Code);

const { functions } = useChat();
const canSave = computed(() => functions.value !== undefined);

const asPort = (def: Json) => parsePortType(def) as Port;
const aboutOf = (def: Json) => (typeof def === "object" ? ((def as Record<string, Json>).description as string | undefined) : undefined);
/** Each kind of ports that it has, with what each of them is. */
const parts = computed(() => {
  const { ins, outs, events, calls, callers = {} } = written.value;
  const values = (ports: Record<string, Json>) =>
    Object.entries(ports).map(([name, def]) => ({ name, type: describeType(asPort(def)), about: aboutOf(def) }));
  const groups = (ports: Record<string, Json>, part: "data" | "args") =>
    Object.entries(ports).map(([name, def]) => {
      const { [part]: fields = {}, result = {} } = def as Record<string, Record<string, Json>>;
      const [given, returned] = [fields, result].map((values) => Object.keys(values).join(", "));
      return { name, type: `${given}${returned ? ` → ${returned}` : ""}`.trim(), about: aboutOf(def) };
    });
  return [
    { title: "Inputs", ports: values(ins) },
    { title: "Outputs", ports: values(outs) },
    { title: "Calls", ports: groups(calls, "args") },
    { title: "Events", ports: groups(events, "data") },
    { title: "Call outputs", ports: groups(callers, "args") },
  ].filter(({ ports }) => ports.length > 0);
});

// --- Trying it ---

const canTry = computed(() => canSave.value && written.value.kind === "function");
const fields = computed(() => Object.entries(written.value.ins).map(([name, def]) => ({ name, type: asPort(def) })));
const given = shallowRef<Record<string, Json>>({});
const valueOf = ({ name, type }: { name: string; type: Port }) => given.value[name] ?? initialValue(type);
const result = shallowRef<{ outs?: Record<string, Json>; problem?: string } | null>(null);

async function attempt() {
  const { ins, outs, code } = written.value;
  const values = Object.fromEntries(fields.value.map((field) => [field.name, valueOf(field)]).filter(([, value]) => value !== null));
  try {
    result.value = await functions.value!.calls.try({ ins, outs, code, values } as never);
  } catch (error) {
    result.value = { problem: (error as Error).message };
  }
}

// --- Saving it ---

const problem = shallowRef("");
const isSaving = shallowRef(false);
async function save() {
  isSaving.value = true;
  problem.value = "";
  const { calls } = functions.value as RemoteObject<DefinitionOf<"Functions@1">>;
  const { kind, name, ins, outs, events, calls: own, callers = {}, code } = written.value;
  try {
    const { type } = await (kind === "script"
      ? calls.saveScript({ name, ins, outs, events, calls: own, callers, code } as never)
      : calls.save({ name, ins, outs, code } as never));
    emit("answer", type);
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <dl v-for="{ title, ports } in parts" :key="title">
    <dt>{{ title }}</dt>
    <dd v-for="{ name, type, about } in ports" :key="name">
      <code>{{ name }}</code> <span class="dim">{{ type }}</span> {{ about }}
    </dd>
  </dl>
  <pre tabindex="0" aria-label="Code">{{ written.code }}</pre>
  <fieldset v-if="canTry" class="try">
    <legend>Try it, without saving it</legend>
    <div v-for="field in fields" :key="field.name" class="field">
      <span>{{ field.name }}</span>
      <ValueControl
        :type="field.type"
        :value="valueOf(field)"
        :label="field.name"
        live
        @change="given = { ...given, [field.name]: $event }"
      />
    </div>
    <button type="button" @click="attempt">Try</button>
    <output v-if="result" :class="{ problem: result.problem }">
      <template v-if="result.problem">{{ result.problem }}</template>
      <span v-for="(value, name) in result.outs" v-else :key="name">{{ name }} = {{ JSON.stringify(value) }}</span>
    </output>
  </fieldset>
  <p class="dim">
    {{
      canSave
        ? "The code can do everything that the flow server can, so only save it if you understand what it does. No flow uses it before it is deployed."
        : "Only somebody who may write code can save this, while the app Flows runs."
    }}
  </p>
  <div class="chips">
    <button type="button" :disabled="!canSave || isSaving || isSending" @click="save">Save it</button>
    <button type="button" :disabled="isSaving || isSending" @click="emit('answer', '')">No</button>
  </div>
  <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
</template>

<style scoped>
dl,
dd {
  margin: 0;
}
dt {
  font-size: 0.85rem;
  font-weight: 600;
}
.try {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
  margin: 0;
  padding: 0.6rem 0.8rem;
  border: 1px solid var(--line);
  border-radius: 0.45rem;
}
.field {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  align-items: center;
}
output {
  display: grid;
}
</style>
