<script setup lang="ts">
// Makes a value that all flows can use, or changes one (DESIGN 11.9).
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { describeType } from "@mixion/ui/text";
import { computed, onMounted, ref } from "vue";
import type { FlowContent } from "../shared/flow";
import FormDialog from "@mixion/ui/FormDialog.vue";
import { type FlowObject, useStore } from "./store";

const props = defineProps<{
  /** The id of the one to change. Without it, this makes a new one. */
  id?: string | undefined;
}>();
const emit = defineEmits<{ close: []; made: [made: { id: string; name: string }] }>();

const { lists, around, flows, sharedValues } = useStore();
const before = props.id ? lists.objects.value.get(props.id) : undefined;
const type = before && around.type(before.descriptor.type);

const KINDS = { boolean: "On or off", number: "A number", string: "A text", choice: "One of several choices", color: "A colour" };
type Kind = keyof typeof KINDS;

const name = ref(before?.descriptor.name ?? "");
const kind = ref<Kind>("boolean");
const options = ref("");
const unit = ref("");
const [lowest, highest] = [ref<number | "">(""), ref<number | "">("")];
const description = ref("");

async function save() {
  if (before) {
    if (name.value.trim() !== before.descriptor.name) await (before.object as any).calls.rename({ name: name.value });
    return;
  }
  const isRange = kind.value === "number" && (lowest.value !== "" || highest.value !== "");
  if (isRange && (lowest.value === "" || highest.value === "")) throw new Error("Give both the lowest and the highest number, or none of them");
  const maker = sharedValues.value as unknown as RemoteObject<DefinitionOf<"SharedValues@1">>;
  const { object } = await maker.calls.make({
    name: name.value,
    kind: kind.value,
    description: description.value,
    ...(kind.value === "choice" && { options: options.value.split("\n") }),
    ...(kind.value === "number" && { unit: unit.value }),
    ...(isRange && { range: [Number(lowest.value), Number(highest.value)] }),
  });
  emit("made", { id: object, name: name.value.trim() });
}

/** The flows that have it, in the draft or in what runs. Null until they have been read. */
const usedIn = ref<string[] | null>(null);
const problem = ref("");
onMounted(async () => {
  if (!before) return;
  const has = (flow: FlowContent | null) => Object.values(flow?.nodes ?? {}).some(({ object }) => object === props.id);
  try {
    const found = await Promise.all(
      flows.value.map(async ({ object, descriptor }) => {
        const { ins, outs } = object as unknown as FlowObject;
        const contents = (await Promise.all([ins.draft.get(), outs.active.get()])) as (FlowContent | null)[];
        return contents.some(has) ? [descriptor.name] : [];
      }),
    );
    usedIn.value = found.flat();
  } catch (error) {
    problem.value = (error as Error).message;
  }
});
const usedText = computed(() => {
  if (problem.value) return `It is not known which flows use it: ${problem.value}`;
  if (!usedIn.value) return "Looking for the flows that use it…";
  return usedIn.value.length === 0 ? "No flow uses it." : `It is used in: ${usedIn.value.join(", ")}`;
});

async function remove() {
  const isUsed = (usedIn.value?.length ?? 1) > 0;
  const warning = isUsed ? `${usedText.value}\n\nThey will have a problem without it. ` : "";
  if (!confirm(`${warning}Remove ${before!.descriptor.name}? This cannot be undone.`)) throw new Error("It was not removed");
  await before!.object.remove();
}
</script>

<template>
  <FormDialog :title="before ? before.descriptor.name : 'New shared value'" :button="before ? 'Save' : 'Make it'" :submit="save" @close="emit('close')">
    <p class="dim">All flows can set and follow a shared value. The latest change counts, and it is kept after a restart.</p>
    <label>
      Name
      <input v-model="name" type="text" required placeholder="Somebody is home" autofocus />
    </label>
    <template v-if="!before">
      <label>
        What it is
        <select v-model="kind">
          <option v-for="(text, value) in KINDS" :key="value" :value>{{ text }}</option>
        </select>
      </label>
      <label v-if="kind === 'choice'">
        The choices, one on each line
        <textarea v-model="options" rows="4" required :placeholder="'Home\nAway\nNight'" />
        <small class="dim">It begins with the first. They cannot be changed later.</small>
      </label>
      <div v-if="kind === 'number'" class="number">
        <label>Unit <input v-model="unit" type="text" placeholder="°C" /></label>
        <label>Lowest <input v-model="lowest" type="number" step="any" /></label>
        <label>Highest <input v-model="highest" type="number" step="any" /></label>
      </div>
      <label>
        What it is for
        <input v-model="description" type="text" placeholder="On while at least one of us is at home" />
      </label>
    </template>
    <template v-else>
      <p v-if="type">{{ type.description }} <span class="dim">({{ describeType(type.outs.value!) }})</span></p>
      <p :class="{ dim: !problem }">{{ usedText }}</p>
    </template>
    <template #other="{ run, isBusy }">
      <button v-if="before" type="button" class="quiet" :disabled="isBusy" @click="run(remove)">Remove</button>
    </template>
  </FormDialog>
</template>

<style scoped>
label {
  display: grid;
  gap: 0.3rem;
}
.number {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.6rem;
}
input,
select,
textarea {
  width: 100%;
}
</style>
