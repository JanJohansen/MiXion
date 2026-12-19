<script setup lang="ts">
// A button for each scene, the two sliders for the lamps, and perhaps a line for each member (DESIGN 14.17).
import type { Json } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import Icon from "@mixion/ui/Icon.vue";
import { computed, ref } from "vue";
import { useMayEdit } from "./may-edit";
import MemberLine from "./MemberLine.vue";
import { useSetting } from "./setting";

const props = defineProps<{ object: RemoteObject }>();
const group = computed(() => props.object as unknown as RemoteObject<DefinitionOf<"Scenes@1">>);
const { value: scenes } = useValue(() => group.value.outs.scenes);
const { value: scene } = useValue(() => group.value.outs.scene);
const { value: isChanged } = useValue(() => group.value.outs.isChanged);
const { value: showMembers } = useValue(() => group.value.ins.showMembers);
const { value: members } = useValue(() => group.value.outs.members);
const canSave = useMayEdit(() => props.object.descriptor.lineage);
const sliderOf = (name: string) => useSetting(() => ({ object: props.object, name, hasOut: false }));
const { value: brightness, set: setBrightness, problem: brightnessProblem } = sliderOf("brightness");
const { value: warmth, set: setWarmth, problem: warmthProblem } = sliderOf("colorTemperature");
const numberIn = (event: Event) => Number((event.target as HTMLInputElement).value);

const problem = ref("");
const trouble = computed(() => problem.value || brightnessProblem.value || warmthProblem.value);
async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  await action().catch((error: Error) => (problem.value = error.message));
}
/** The sliders go on from there. */
const tell = (object: string, values: Record<string, Json>) => attempt(() => group.value.calls.adjusted({ object, values }));
</script>

<template>
  <div class="inside">
    <div class="scenes">
      <button
        v-for="name in scenes ?? []"
        :key="name"
        type="button"
        :aria-pressed="name === scene"
        @click="attempt(() => group.calls.choose({ scene: name }))"
      >
        {{ name }}
      </button>
      <p v-if="scenes?.length === 0" class="dim">
        Set the lamps as you like, and save that as a scene under “Groups with scenes”.
      </p>
    </div>
    <label class="line">
      <Icon name="sun" />
      <input
        type="range"
        min="0"
        max="100"
        aria-label="Brightness"
        :value="brightness ?? 100"
        @input="setBrightness(numberIn($event))"
      />
    </label>
    <label class="line">
      <Icon name="thermometer-simple" />
      <!-- Most lamps can do this much. Until it is used, each lamp has the colour of the scene. -->
      <input
        type="range"
        min="2200"
        max="6500"
        step="50"
        aria-label="Colour temperature"
        :value="warmth ?? 3500"
        :class="{ unset: warmth == null }"
        @input="setWarmth(numberIn($event))"
      />
    </label>
    <button
      v-if="isChanged && scene && canSave"
      type="button"
      class="quiet save"
      @click="attempt(() => group.calls.save({ scene: scene! }))"
    >
      Save in {{ scene }}
    </button>
    <p v-if="trouble" class="problem" role="alert">{{ trouble }}</p>
    <ul v-if="showMembers" aria-label="Each device">
      <MemberLine v-for="id in members ?? []" :id :key="id" @changed="tell(id, $event)" />
    </ul>
  </div>
</template>

<style scoped>
.inside {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.45rem;
  justify-content: space-between;
  min-height: 0;
  overflow-y: auto;
}
.inside > * {
  flex: none;
}
ul {
  margin: 0;
  padding: 0.3rem 0 0;
  border-top: 1px solid var(--line);
  list-style: none;
}
.scenes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(5.5rem, 1fr));
  gap: 0.5rem;
}
.scenes button {
  min-height: 2.6rem;
  border-color: transparent;
  background: var(--back);
}
.scenes button[aria-pressed="true"] {
  background: var(--device);
  color: var(--panel);
  font-weight: 600;
}
.line {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  color: var(--dim);
}
input {
  flex: 1;
  min-width: 0;
  accent-color: var(--device);
}
.unset {
  opacity: 0.55;
}
.save {
  align-self: start;
  padding: 0.1rem 0.4rem;
}
</style>
