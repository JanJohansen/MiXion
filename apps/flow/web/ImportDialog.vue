<script setup lang="ts">
// Makes a new flow from a file. Asks which devices to use, and what to do with the code.
import { computed, ref } from "vue";
import { type FlowContent, splitEnd } from "../shared/flow";
import { type CodePlan, codeTypesIn, devicesIn, fits, type FlowFile, missingTypes, planCode, replaceInFlow } from "./files";
import FormDialog from "@mixion/ui/FormDialog.vue";
import { versionText } from "./logic";
import { knownCode, useStore } from "./store";

const props = defineProps<{ file: FlowFile; create: (name: string, draft: FlowContent) => Promise<unknown> }>();
const emit = defineEmits<{ close: [] }>();

const { functions, lists, around, hasIcons } = useStore();
const { draft } = props.file;
const name = ref(props.file.name);

// --- Devices ---

const linkedNodes = new Set(
  Object.values(draft.links ?? {}).flatMap(({ from, to }) => [from, to].map((end) => splitEnd(end).node)),
);
const isLinked = (device: string) =>
  Object.entries(draft.nodes ?? {}).some(([id, { object }]) => object === device && linkedNodes.has(id));

const devices = computed(() => {
  const all = [...lists.objects.value.values()]
    .map(({ descriptor }) => descriptor)
    .filter(({ internal }) => !internal)
    .sort((a, b) => a.name.localeCompare(b.name));
  return devicesIn(draft).map((id) => {
    const { name = id, type = "" } = props.file.devices[id] ?? {};
    const fitting = all.filter((object) => fits(draft, id, object.id, around));
    const isSameType = ({ lineage }: { lineage: string[] }) => lineage.includes(type);
    // Without links, everything fits, so only the same type is useful.
    const others = isLinked(id) ? fitting.filter((object) => !isSameType(object)) : [];
    return { id, name, type, choices: [...fitting.filter(isSameType), ...others] };
  });
});
/** By the id in the file. Without a choice, the node keeps it, and the flow has a problem. */
const chosen = ref<Record<string, string>>(
  Object.fromEntries(devices.value.map(({ id, choices }) => [id, choices.some((own) => own.id === id) ? id : ""])),
);

// --- Code ---

const hasCode = Object.keys(props.file.code).length > 0;
const canCode = computed(() => functions.object.value !== undefined);
/** With what there was when the dialog was opened, since adding the code changes it. */
const plans = planCode(props.file.code, canCode.value ? knownCode(functions) : []);
const added = plans.filter(({ state }) => state !== "same");
const keyOf = ({ versions }: CodePlan) => versions[0]!.type;
const isExtended = ref<Record<string, boolean>>(Object.fromEntries(plans.map((plan) => [keyOf(plan), false])));

const missing = computed(() => {
  const types = missingTypes(canCode.value ? props.file : { ...props.file, code: {} }, around);
  return types.map((type) => ({ type, plugin: props.file.plugins.find((plugin) => plugin.types.includes(type)) }));
});
/** Code that is here under the same name, but that could not be compared. */
const assumed = computed(() =>
  codeTypesIn(draft).filter((type) => around.isOffered(type) && (!canCode.value || !props.file.code[type])),
);

async function submit() {
  const types = new Map<string, string>();
  if (canCode.value) {
    const { save, saveScript } = functions.object.value!.calls;
    for (const plan of plans) {
      const target = plan.state === "taken" && !isExtended.value[keyOf(plan)] ? plan.freeName : plan.name;
      for (const { type, content, same } of plan.versions) {
        const { events, calls, icon, ...others } = content;
        const given = { name: target, ...others, ...(hasIcons.value && icon && { icon }) };
        const add = async () => (await (plan.kind === "script" ? saveScript({ ...given, events, calls }) : save(given))).type;
        types.set(type, same ?? (await add()));
      }
    }
  }
  const replaced = new Map(Object.entries(chosen.value).filter(([, id]) => id));
  await props.create(name.value.trim(), replaceInFlow(draft, types, replaced));
}
</script>

<template>
  <FormDialog
    :title="`Import ${file.name}`"
    :button="canCode && added.length > 0 ? 'Import, and add the code' : 'Import'"
    :is-disabled="!name.trim()"
    :submit
    @close="emit('close')"
  >
    <label class="field">
      Name of the flow
      <input v-model="name" type="text" maxlength="100" required />
    </label>

    <section v-if="devices.length > 0">
      <h3>Devices</h3>
      <p class="dim">Choose which of yours to use. Those that fit the links are listed.</p>
      <label v-for="{ id, name, type, choices } in devices" :key="id" class="device">
        <span>
          {{ name }} <small class="dim">{{ type }}</small>
        </span>
        <select v-model="chosen[id]" :aria-label="`Instead of ${name}`">
          <option value="">{{ choices.length > 0 ? "Choose later" : "None of yours fit" }}</option>
          <option v-for="choice in choices" :key="choice.id" :value="choice.id">
            {{ choice.name }}{{ choice.online ? "" : " (offline)" }}
          </option>
        </select>
      </label>
    </section>

    <section v-if="hasCode && canCode">
      <h3>Code</h3>
      <p v-if="added.length > 0" class="warn">
        This file has code, which can do everything that the flow server can. Only add it if you trust it.
      </p>
      <div v-for="plan in plans" :key="keyOf(plan)" class="field">
        <p v-if="plan.state === 'same'">
          The {{ plan.kind }} <b>{{ plan.name }}</b> <span class="dim">is here already, with the same code.</span>
        </p>
        <details v-else :open="added.length === 1">
          <summary>
            The {{ plan.kind }} <b>{{ plan.name }}</b>
          </summary>
          <template v-for="{ type, content } in plan.versions" :key="type">
            <small v-if="plan.versions.length > 1" class="dim">{{ versionText(type) }}</small>
            <pre>{{ content.code }}</pre>
          </template>
        </details>
        <template v-if="plan.state === 'taken'">
          <p class="dim">You have something else with this name.</p>
          <label>
            <input v-model="isExtended[keyOf(plan)]" type="radio" :name="keyOf(plan)" :value="false" />
            Call it {{ plan.freeName }}
          </label>
          <label v-if="plan.canExtend">
            <input v-model="isExtended[keyOf(plan)]" type="radio" :name="keyOf(plan)" :value="true" />
            Make it a new version of yours
          </label>
        </template>
      </div>
    </section>
    <p v-else-if="hasCode" class="warn">
      This file has code, and this browser does not have the permission to add it. Somebody who has it can import the flow.
    </p>
    <p v-if="assumed.length > 0" class="dim">
      The flow will use what is here as {{ assumed.map(versionText).join(", ") }}. It could not be checked that the code is
      the same.
    </p>

    <section v-if="missing.length > 0">
      <h3>Missing here</h3>
      <p class="dim">The flow cannot be deployed without these nodes.</p>
      <ul>
        <li v-for="{ type, plugin } in missing" :key="type">
          {{ versionText(type) }}
          <template v-if="plugin">
            from the plugin {{ plugin.title }}
            <code v-if="plugin.repository">bun mixion plugin add {{ plugin.repository }}</code>
          </template>
        </li>
      </ul>
    </section>
  </FormDialog>
</template>

<style scoped>
.field,
section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.4rem;
}
section {
  gap: 0.6rem;
}
h3 {
  margin: 0;
  font-size: 0.95rem;
}
.device {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.6rem;
  align-items: center;
}
.warn {
  color: var(--warn);
}
pre {
  max-height: 16rem;
  margin: 0.3rem 0 0;
  padding: 0.6rem;
  overflow: auto;
  font-size: 0.85rem;
  background: var(--back);
  border-radius: 0.45rem;
}
ul {
  margin: 0;
  padding-left: 1.2rem;
}
</style>
