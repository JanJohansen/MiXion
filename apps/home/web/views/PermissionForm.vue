<script setup lang="ts">
// Edits what a device may do.
import { ACTIONS, parsePermissions, type Permissions } from "@mixion/core";
import { ref } from "vue";

const props = defineProps<{ permissions: Permissions; button: string }>();
const emit = defineEmits<{ submit: [permissions: Permissions]; cancel: [] }>();

const TEXTS = {
  share: ["Share", "share objects of these types, or offer them"],
  read: ["Read", "see them, and their values and events"],
  control: ["Control", "set their ins, and make calls"],
  create: ["Create", "create them from an offer"],
} as const;

const texts = ref(
  Object.fromEntries(ACTIONS.map((action) => [action, props.permissions[action].join(", ")])) as Record<
    (typeof ACTIONS)[number],
    string
  >,
);
const record = ref(props.permissions.record);
const code = ref(props.permissions.code);
const system = ref(props.permissions.system);
const admin = ref(props.permissions.admin);
const problem = ref("");

function submit() {
  const lists = ACTIONS.map((action) => [action, texts.value[action].split(/[\s,]+/).filter(Boolean)]);
  try {
    const flags = { record: record.value, code: code.value, system: system.value, admin: admin.value };
    emit("submit", parsePermissions({ ...Object.fromEntries(lists), ...flags }));
    problem.value = "";
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <form @submit.prevent="submit">
    <label v-for="action in ACTIONS" :key="action">
      <b>{{ TEXTS[action][0] }}</b>
      <input v-model="texts[action]" type="text" placeholder="nothing" spellcheck="false" autocapitalize="off" />
      <small class="dim">{{ TEXTS[action][1] }}</small>
    </label>
    <p class="dim hint">
      Names of types, such as <code>Lamp</code>, <code>homeassistant.*</code> or <code>*</code> for everything.
      Types that extend them are included.
    </p>
    <div class="flags">
      <label><input v-model="record" type="checkbox" /> Record the history of other devices</label>
      <label>
        <input v-model="code" type="checkbox" /> See and change the code of functions and scripts, which can do everything
        that the flow server can
      </label>
      <label>
        <input v-model="system" type="checkbox" /> Let AI agents change files and run commands on the machine, and
        answer when they ask for it
      </label>
      <label>
        <input v-model="admin" type="checkbox" /> Approve devices and plugins, and change permissions. This includes the
        two above
      </label>
    </div>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div class="chips">
      <button type="submit" class="main">{{ button }}</button>
      <button type="button" @click="emit('cancel')"><slot name="cancel">Cancel</slot></button>
    </div>
  </form>
</template>

<style scoped>
form {
  display: grid;
  gap: 0.6rem;
}
form > label {
  display: grid;
  grid-template-columns: 5rem minmax(0, 18rem) minmax(0, 1fr);
  gap: 0.25rem 0.8rem;
  align-items: center;
}
.hint {
  font-size: 0.88rem;
}
.flags {
  display: grid;
  gap: 0.2rem;
}
@media (max-width: 50rem) {
  form > label {
    grid-template-columns: 5rem minmax(0, 1fr);
  }
  form > label small {
    grid-column: 2;
  }
}
</style>
