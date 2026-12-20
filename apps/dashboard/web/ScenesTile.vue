<script setup lang="ts">
// A button for each scene, the two sliders for the lamps, and perhaps a line for each member (DESIGN 14.17).
import type { Json } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed, ref } from "vue";
import { useMayEdit } from "./may-edit";
import MemberLine from "./MemberLine.vue";
import { useSetting } from "./setting";
import SlideBar from "./SlideBar.vue";
import TileHead from "./TileHead.vue";

const props = defineProps<{ object: RemoteObject; icon: string; name: string }>();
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
  <TileHead :icon :name>
    <button v-if="isChanged && scene && canSave" type="button" class="save plain" @click="attempt(() => group.calls.save({ scene: scene! }))">
      Save in {{ scene }}
    </button>
  </TileHead>
  <div class="inside">
    <div class="scenes">
      <button
        v-for="other in scenes ?? []"
        :key="other"
        type="button"
        class="touch"
        :aria-pressed="other === scene"
        @click="attempt(() => group.calls.choose({ scene: other }))"
      >
        {{ other }}
      </button>
      <p v-if="scenes?.length === 0" class="dim">
        Set the lamps as you like, and save that as a scene. The group is beside the dashboards while you edit.
      </p>
    </div>
    <div class="bars">
      <SlideBar :value="(brightness as number | null) ?? 100" label="Brightness" icon="sun" @slide="setBrightness" />
      <!-- Most lamps can do this much. Until it is used, each lamp has the colour of the scene. -->
      <SlideBar
        :value="(warmth as number | null) ?? 3500"
        :min="2200"
        :max="6500"
        :step="50"
        label="Colour temperature"
        icon="thermometer-simple"
        is-warmth
        :is-unset="warmth == null"
        @slide="setWarmth"
      />
    </div>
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
  gap: 0.6rem;
  justify-content: space-between;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}
.inside > * {
  flex: none;
}
ul {
  display: grid;
  gap: 0.35rem;
  margin: 0;
  padding: 0.5rem 0 0;
  border-top: 1px solid var(--line);
  list-style: none;
}
.scenes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(4.5rem, 1fr));
  gap: 0.5rem;
}
.scenes > p {
  grid-column: 1 / -1;
}
.bars {
  display: flex;
  gap: 0.5rem;
}
.save {
  flex: none;
  height: 2.75rem;
  margin: 0 -0.25rem;
  padding: 0 0.5rem;
  color: var(--accent);
}
</style>
