<script setup lang="ts">
// Edits what a client may do, or an agent that has permissions of its own.
import { ACTIONS, parsePermissions, type Permissions } from "@mixion/core";
import { computed, ref } from "vue";
import { type Profile, profileOf, withProfile } from "../logic";

const props = defineProps<{ permissions: Permissions; button: string; isAgent?: boolean }>();
const emit = defineEmits<{ submit: [permissions: Permissions]; cancel: [] }>();

const TEXTS = {
  share: ["Share", "share objects of these types, or offer them"],
  read: ["Read", "see them, and their values and events"],
  control: ["Control", "use them: set their ins, and make calls"],
  edit: ["Edit", "change what they are, such as the tiles of a dashboard or the nodes of a flow"],
  create: ["Create", "create them from an offer"],
  act: ["Act", "do all this for whoever asks, if they may do it themselves. For programs that run agents"],
} as const;
const PROFILES: Record<Profile, [string, string]> = {
  user: ["User", "Sees and uses everything, and asks agents"],
  developer: ["Developer", "Also changes and makes dashboards, flows, groups and functions"],
  administrator: ["Administrator", "Also approves clients and plugins, and decides who may do what"],
};
/** A hub that has not been restarted since an update does not know all of them. */
const known = ACTIONS.filter(
  (action) => action in props.permissions && !(props.isAgent && (action === "share" || action === "act")),
);
const profiles = Object.entries(PROFILES).filter(([name]) => !props.isAgent || name !== "administrator") as [Profile, [string, string]][];
const hasProfiles = known.includes("edit");

const texts = ref(
  Object.fromEntries(known.map((action) => [action, props.permissions[action].join(", ")])) as Record<
    (typeof ACTIONS)[number],
    string
  >,
);
const record = ref(props.permissions.record);
const code = ref(props.permissions.code);
const system = ref(props.permissions.system);
const admin = ref(props.permissions.admin);
const problem = ref("");

const lists = () => Object.fromEntries(known.map((action) => [action, texts.value[action].split(/[\s,]+/).filter(Boolean)]));
const flags = () => ({ record: record.value, code: code.value, system: system.value, admin: admin.value });
const profile = computed(() => {
  try {
    return profileOf(parsePermissions({ ...lists(), ...flags() }));
  } catch {
    return "";
  }
});

function choose(name: Profile) {
  const chosen = withProfile(name, parsePermissions({ share: lists().share ?? [] }));
  for (const action of known) texts.value[action] = chosen[action].join(", ");
  ({ record: record.value, code: code.value, system: system.value, admin: admin.value } = chosen);
}

function submit() {
  try {
    const { edit, act, ...rest } = parsePermissions({ ...lists(), ...flags() });
    emit("submit", (hasProfiles ? { ...rest, edit, act } : rest) as Permissions);
    problem.value = "";
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <form @submit.prevent="submit">
    <fieldset v-if="hasProfiles">
      <legend>Profile</legend>
      <label v-for="[name, [title, about]] in profiles" :key="name" :class="{ chosen: profile === name }">
        <input type="radio" name="profile" :checked="profile === name" @change="choose(name)" />
        <b>{{ title }}</b>
        <small class="dim">{{ about }}</small>
      </label>
    </fieldset>
    <label v-for="action in known" :key="action">
      <b>{{ TEXTS[action][0] }}</b>
      <input v-model="texts[action]" type="text" placeholder="nothing" spellcheck="false" autocapitalize="off" />
      <small class="dim">{{ TEXTS[action][1] }}</small>
    </label>
    <p class="dim hint">
      Names of types, such as <code>Lamp</code>, <code>homeassistant.*</code> or <code>*</code> for everything.
      Types that extend them are included.
    </p>
    <div class="flags">
      <label v-if="!isAgent"><input v-model="record" type="checkbox" /> Record the history of other clients</label>
      <label>
        <input v-model="code" type="checkbox" /> See and change the code of functions and scripts, which can do everything
        that the flow server can
      </label>
      <label v-if="!isAgent">
        <input v-model="system" type="checkbox" /> Let AI agents change files and run commands on the machine, and
        answer when they ask for it
      </label>
      <label v-if="!isAgent">
        <input v-model="admin" type="checkbox" /> Approve clients and plugins, and change permissions. This includes the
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
fieldset {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr));
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 0.35rem;
  font-weight: 600;
}
fieldset label {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.1rem 0.5rem;
  align-items: center;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
}
fieldset label.chosen {
  border-color: var(--accent);
}
fieldset small {
  grid-column: 2;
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
