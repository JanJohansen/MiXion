<script setup lang="ts">
// Makes a group with scenes, or changes one: what belongs to it, and its scenes (DESIGN 14.17).
import type { ResolvedType } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub, useValue } from "@mixion/sdk/vue";
import FormDialog from "@mixion/ui/FormDialog.vue";
import { ref } from "vue";
import { sceneIns } from "../shared/scenes";
import ObjectPicker from "./ObjectPicker.vue";

const props = defineProps<{
  maker: RemoteObject<DefinitionOf<"ScenesMaker@1">>;
  /** Without one, this makes a new group. */
  group?: { object: RemoteObject<DefinitionOf<"Scenes@1">>; name: string } | undefined;
}>();
const emit = defineEmits<{ close: [] }>();

const name = ref(props.group?.name ?? "");
const members = ref<string[]>([]);
const hub = useHub();
const showMembers = ref(false);
const isReady = ref(!props.group);
const { value: scenes } = useValue(() => props.group?.object.outs.scenes);
const scene = ref("");
const note = ref("");
const problem = ref("");
const fits = (type: ResolvedType) => !type.lineage.includes("Scenes@1") && sceneIns(type).length > 0;

async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  note.value = "";
  await action().catch((error: Error) => (problem.value = error.message));
}
async function readMembers() {
  members.value = [...((await props.group!.object.outs.members.get()) ?? [])];
  showMembers.value = (await props.group!.object.ins.showMembers.get()) ?? false;
  isReady.value = true;
}
if (props.group) void attempt(readMembers);

const saveMembers = () =>
  props.maker.calls.setMembers({ object: props.group!.object.id, members: members.value });
async function submit() {
  const wanted = name.value.trim();
  if (!props.group) {
    const { object } = await props.maker.calls.make({ name: wanted, members: members.value });
    if (showMembers.value) await hub.object(object, "Scenes@1").ins.showMembers.set(true);
    return;
  }
  await saveMembers();
  await props.group.object.ins.showMembers.set(showMembers.value);
  if (wanted !== props.group.name) await props.group.object.calls.rename({ name: wanted });
}
async function saveScene() {
  const saved = scene.value.trim();
  // What was just chosen above must be in the scene.
  await saveMembers();
  await props.group!.object.calls.save({ scene: saved });
  note.value = `${saved} is now how everything is.`;
  scene.value = "";
}
function remove() {
  if (!confirm(`Remove ${props.group!.name} and its scenes? This cannot be undone.`)) return;
  void attempt(async () => {
    await props.maker.calls.remove({ object: props.group!.object.id });
    emit("close");
  });
}
</script>

<template>
  <FormDialog
    :title="group ? group.name : 'New group with scenes'"
    button="Save"
    :is-disabled="!name.trim() || !isReady"
    :submit
    @close="emit('close')"
  >
    <label>Name <input v-model="name" type="text" maxlength="60" placeholder="Light in the kitchen" /></label>
    <fieldset>
      <legend>What belongs to it</legend>
      <ObjectPicker v-model="members" :fits is-many />
      <label class="check"><input v-model="showMembers" type="checkbox" /> Show each device in the tile</label>
    </fieldset>
    <fieldset v-if="group">
      <legend>Scenes</legend>
      <div v-for="saved in scenes ?? []" :key="saved" class="row">
        <span>{{ saved }}</span>
        <button type="button" class="quiet" @click="attempt(() => group!.object.calls.choose({ scene: saved }))">
          Use
        </button>
        <button
          type="button"
          class="quiet"
          :aria-label="`Remove the scene ${saved}`"
          @click="attempt(() => group!.object.calls.forget({ scene: saved }))"
        >
          Remove
        </button>
      </div>
      <div class="row">
        <input
          v-model="scene"
          type="text"
          maxlength="60"
          placeholder="Evening"
          aria-label="Name of the scene"
          @keydown.enter.prevent="scene.trim() && isReady && attempt(saveScene)"
        />
        <button type="button" :disabled="!scene.trim() || !isReady" @click="attempt(saveScene)">
          Save as it is now
        </button>
      </div>
      <small class="dim">Set everything as you like first. A scene with the same name is replaced.</small>
      <p v-if="note" role="status">{{ note }}</p>
      <button type="button" class="quiet remove" @click="remove">Remove this group</button>
    </fieldset>
    <p v-else class="dim">Scenes are made afterwards, from how everything is then.</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </FormDialog>
</template>

<style scoped>
fieldset {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 0.3rem;
  padding: 0;
  font-weight: 600;
}
.row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}
.row > :first-child {
  flex: 1;
  min-width: 0;
}
.remove {
  justify-self: start;
}
</style>
