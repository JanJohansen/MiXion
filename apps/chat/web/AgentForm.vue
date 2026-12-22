<script setup lang="ts">
// An agent: which model answers, and how it should behave.
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub } from "@mixion/sdk/vue";
import type { ReadAloud } from "@mixion/ui/talk-logic";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import AccessSelect from "./AccessSelect.vue";
import {
  type AccessChoice,
  accessOf,
  addressOf,
  isSameModel,
  type Model,
  modelChoices,
  type Provider,
  type Rules,
  rulesFor,
} from "./logic";
import { latestAgent, useChat, useModel } from "./store";
import ThinkingSelect from "./ThinkingSelect.vue";

const { id } = defineProps<{ id: string; isFirst?: boolean }>();
const { harnesses, providers, objects, types, links, instructions: shared, skills } = useChat();
const hub = useHub();
const item = computed(() => objects.value.get(id));
const agent = computed(() => item.value?.object as RemoteObject<DefinitionOf<"Agent@1">> | undefined);

const name = ref(id ? "" : "Assistant");
const model = shallowRef<Model | null>(null);
const instructions = ref(
  id ? "" : "You are a friendly assistant in somebody's home. Answer briefly, in the language of the question.",
);
const thinking = ref("");
const readAloud = ref<ReadAloud>("spoken");
/** The page can be newer than the server behind it. */
const hasChoices = computed(() => "readAloud" in (types.value.get("Agent@1")?.ins ?? {}));
const about = useModel(() => model.value);
const harness = ref<string | null>(null);
/** What it may do. A new agent may use objects, and asks before it uses files and commands. */
const rules = shallowRef<Rules>({});
const access = ref<AccessChoice>(id ? "none" : "use");
const own = ref<"off" | "ask" | "on">("ask");
const flows = ref<"off" | "read" | "draft">("off");
const folder = ref("");
const chosenSkills = ref<string[]>([]);
const wasTrusted = ref(false);
const isLoaded = ref(!id);
const problem = ref("");
const isSaving = ref(false);

async function attempt(action: () => Promise<unknown>) {
  isSaving.value = true;
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isSaving.value = false;
  }
}

// The first time that the agent is there. Later changes by others do not replace what is written.
const stopWaiting = watch(
  agent,
  (agent) => {
    if (!agent || isLoaded.value) return;
    void attempt(async () => {
      const { ins, outs } = agent;
      const [first, about, mayFlows, level, aloud] = await Promise.all([
        Promise.all([ins.languageModel.get(), ins.instructions.get(), ins.harness.get()]),
        Promise.all([ins.accessRules.get(), ins.ownTools.get(), ins.folder.get(), outs.isTrusted.get(), ins.skills.get()]),
        // An agent from an earlier version does not have it before its server has been restarted.
        agent.has("ins.flows") ? ins.flows.get() : null,
        agent.has("ins.thinking") ? ins.thinking.get() : null,
        agent.has("ins.readAloud") ? ins.readAloud.get() : null,
      ]);
      model.value = first[0];
      instructions.value = first[1] ?? "";
      harness.value = first[2];
      rules.value = about[0] ?? {};
      access.value = accessOf(rules.value);
      wasTrusted.value = about[3] ?? false;
      own.value = about[1] === "ask" && wasTrusted.value ? "on" : (about[1] ?? "ask");
      flows.value = mayFlows ?? "off";
      thinking.value = level ?? "";
      readAloud.value = aloud ?? "spoken";
      folder.value = about[2] ?? "";
      chosenSkills.value = about[4] ?? [];
      name.value = agent.descriptor.name;
      isLoaded.value = true;
    });
  },
  { immediate: true },
);
onScopeDispose(stopWaiting);

/** Its instructions can be its own, or follow a text that several agents share. */
const link = computed(() => [...links.value.values()].find(({ to }) => id && to === `${id}#ins.instructions`));
const linked = computed(() => link.value?.from.split("#")[0] ?? "");
/** What has been chosen here. Null until then. */
const source = ref<string | null>(null);
const follows = computed(() => source.value ?? linked.value);
const sharedText = ref("");
watch(
  () => shared.value.find(({ id }) => id === follows.value)?.object,
  (object, _, onCleanup) => {
    sharedText.value = "";
    if (!object) return;
    const { outs } = object as RemoteObject<DefinitionOf<"Instructions@1">>;
    onCleanup(outs.text.subscribe((text) => (sharedText.value = text ?? "")));
  },
  { immediate: true },
);
async function saveInstructions({ ins }: RemoteObject<DefinitionOf<"Agent@1">>) {
  if (link.value && follows.value !== linked.value) await hub.unlink(link.value.id);
  if (!follows.value) await ins.instructions.set(instructions.value);
  else if (follows.value !== linked.value) {
    await hub.link(`${follows.value}#outs.text`, ins.instructions, { exclusive: true });
  }
}

/** Those that there are, and those that were chosen but are gone. */
const skillChoices = computed(() => [
  ...skills.value.map(({ id, descriptor }) => ({ id, name: descriptor.name, isGone: !descriptor.online })),
  ...chosenSkills.value
    .filter((chosen) => !skills.value.some(({ id }) => id === chosen))
    .map((id) => ({ id, name: id, isGone: true })),
]);

/** What each provider has now. */
const models = ref<Record<string, Provider["models"]>>({});
const stops = new Map<string, () => void>();
watch(
  providers,
  (all) => {
    for (const { id: key, object } of all) {
      if (stops.has(key)) continue;
      const { outs } = object as RemoteObject<DefinitionOf<"ModelProvider@1">>;
      const stop = outs.models.subscribe((value) => (models.value = { ...models.value, [key]: value ?? {} }));
      stops.set(key, stop);
    }
    if (!id) model.value ??= all[0] ? { provider: all[0].id, name: "" } : null;
  },
  { immediate: true },
);
onScopeDispose(() => stops.forEach((stop) => stop()));
const choices = computed(() =>
  modelChoices(
    providers.value.map(({ id, descriptor }) => ({ id, name: descriptor.name, models: models.value[id] ?? {} })),
    model.value,
  ),
);
const chosen = computed(() => choices.value.findIndex((choice) => model.value && isSameModel(choice.model, model.value)));

/** Which harnesses have agents that can use something. */
const tooled = ref<Record<string, boolean>>({});
watch(
  harnesses,
  (all) => {
    for (const { id: key, object } of all) {
      if (stops.has(key)) continue;
      const { outs } = object as RemoteObject<DefinitionOf<"Harness@1">>;
      stops.set(key, outs.usesTools.subscribe((value) => (tooled.value = { ...tooled.value, [key]: value ?? false })));
    }
  },
  { immediate: true },
);
const canUse = computed(() =>
  harness.value ? (tooled.value[harness.value] ?? false) : Object.values(tooled.value).includes(true),
);

const save = () =>
  attempt(async () => {
    const may = {
      accessRules: access.value === "rules" ? rules.value : rulesFor(canUse.value ? access.value : "none"),
      ownTools: own.value === "off" ? ("off" as const) : ("ask" as const),
      flows: canUse.value ? flows.value : ("off" as const),
      folder: folder.value.trim(),
      skills: canUse.value ? [...chosenSkills.value] : [],
    };
    const isTrusted = canUse.value && own.value === "on";
    const title = name.value.trim() || "Agent";
    const value = model.value && { provider: model.value.provider, name: model.value.name ?? "" };
    if (agent.value) {
      const { ins, calls } = agent.value;
      await Promise.all([
        ins.languageModel.set(value),
        saveInstructions(agent.value),
        ins.harness.set(harness.value),
        ins.accessRules.set(may.accessRules),
        ins.ownTools.set(may.ownTools),
        ins.flows.set(may.flows),
        ...(hasChoices.value ? [ins.thinking.set(thinking.value), ins.readAloud.set(readAloud.value)] : []),
        ins.folder.set(may.folder),
        ins.skills.set(may.skills),
        title !== item.value?.descriptor.name && calls.rename({ name: title }),
      ]);
      // A change ends the trust, so it is given again.
      if (isTrusted || wasTrusted.value) await calls.trust({ isTrusted });
    } else {
      const ins = {
        ...may,
        languageModel: value,
        instructions: follows.value ? "" : instructions.value,
        ...(harness.value && { harness: harness.value }),
        ...(hasChoices.value && { thinking: thinking.value, readAloud: readAloud.value }),
      };
      const made = await hub.create("Agent@1", { name: title, ins });
      latestAgent.set(made.id);
      if (follows.value) await saveInstructions(made);
      if (isTrusted) await made.calls.trust({ isTrusted });
    }
    location.hash = addressOf("new");
  });
function remove() {
  if (!confirm("Remove this agent? Its conversations are kept, and can go on.")) return;
  void attempt(async () => {
    await hub.removeObject(id);
    location.hash = addressOf("new");
  });
}
</script>

<template>
  <p v-if="id && !item" class="page dim">This agent is not there.</p>
  <form v-else class="page" @submit.prevent="save">
    <h1>{{ isFirst ? "Welcome" : id ? item?.descriptor.name : "New agent" }}</h1>
    <p v-if="isFirst">
      A conversation needs an agent: a model that answers, and how it should behave. You can change it later.
    </p>
    <label>
      <b>Name</b>
      <input v-model="name" type="text" :disabled="!isLoaded" />
    </label>
    <label>
      <b>Model</b>
      <select
        v-if="choices.length > 0"
        :value="chosen"
        :disabled="!isLoaded"
        @change="model = choices[Number(($event.target as HTMLSelectElement).value)]!.model"
      >
        <option v-if="chosen < 0" :value="-1" disabled>Choose a model</option>
        <option v-for="({ label }, index) in choices" :key="label" :value="index">{{ label }}</option>
      </select>
      <span v-else class="warn">There is no model server. Approve one in Administration, such as Model servers.</span>
    </label>
    <template v-if="hasChoices">
      <label v-if="about.levels.length > 0 || thinking">
        <b>Thinking</b>
        <ThinkingSelect v-model="thinking" :levels="about.levels" usual="As usual" :disabled="!isLoaded" />
        <small class="dim">More can give better answers, which take longer. It can also be chosen in each conversation.</small>
      </label>
      <label>
        <b>Read answers aloud</b>
        <select v-model="readAloud" :disabled="!isLoaded">
          <option value="spoken">Those to what somebody says</option>
          <option value="always">All of them</option>
          <option value="never">None</option>
        </select>
        <small class="dim">In Chat, by the voice in Audio. The button beside “Hold to talk” changes it for one conversation.</small>
      </label>
    </template>
    <div class="part">
      <label>
        <b>Instructions</b>
        <select
          v-if="shared.length > 0 || follows"
          aria-label="Where its instructions are"
          :value="follows"
          :disabled="!isLoaded"
          @change="source = ($event.target as HTMLSelectElement).value"
        >
          <option value="">Its own</option>
          <option v-for="{ id: key, descriptor } in shared" :key="key" :value="key">Shared: {{ descriptor.name }}</option>
          <option v-if="follows && !shared.some(({ id: key }) => key === follows)" :value="follows">
            {{ follows }} (not there)
          </option>
        </select>
      </label>
      <template v-if="follows">
        <textarea :value="sharedText" rows="8" aria-label="Shared instructions" readonly />
        <small class="dim">
          Other agents can use these too. <a :href="addressOf('file', follows)">Change them for all</a>
        </small>
      </template>
      <textarea v-else v-model="instructions" rows="8" aria-label="Instructions" :disabled="!isLoaded" />
    </div>
    <label v-if="harnesses.length > 1">
      <b>Harness</b>
      <select v-model="harness" :disabled="!isLoaded">
        <option :value="null">The first that fits</option>
        <option v-for="{ id: key, descriptor } in harnesses" :key="key" :value="key">{{ descriptor.name }}</option>
      </select>
    </label>
    <fieldset v-if="canUse" class="panel" :disabled="!isLoaded">
      <legend><b>What it may do</b></legend>
      <label>
        Access rules
        <AccessSelect v-model="access" :has-rules="access === 'rules' || accessOf(rules) === 'rules'" />
        <small class="dim">Such as lamps and sensors. It can never use agents, conversations or the administration.</small>
      </label>
      <label>
        Flows
        <select v-model="flows">
          <option value="off">Nothing</option>
          <option value="read">See them</option>
          <option value="draft">See them, and make drafts</option>
        </select>
        <small class="dim">
          {{
            flows === "draft"
              ? "Such as: Help me make a flow that turns on the lamp when somebody walks by. A draft does nothing, and you are always asked before it is deployed. It can only use the things above."
              : "With drafts, it can help you to make flows."
          }}
        </small>
      </label>
      <label>
        Files and commands
        <select v-model="own">
          <option value="off">Nothing</option>
          <option value="ask">Ask each time</option>
          <option value="on">Without asking</option>
        </select>
        <small v-if="own === 'on'" class="warn">
          It can then do everything that your account on the machine can, for whoever may use it. A text that it reads
          could also fool it.
        </small>
        <small v-else class="dim">On the machine that MiXion runs on. With these, it can also extend itself.</small>
      </label>
      <label v-if="own !== 'off'">
        Folder
        <input v-model="folder" type="text" placeholder="One of its own" spellcheck="false" autocapitalize="off" />
        <small class="dim">Where it starts. It may read in this folder without asking.</small>
      </label>
      <div v-if="skillChoices.length > 0" class="part" role="group" aria-label="Skills">
        Skills
        <label v-for="{ id: key, name: skill, isGone } in skillChoices" :key="key" class="check">
          <input v-model="chosenSkills" type="checkbox" :value="key" />
          <span :class="{ warn: isGone }">{{ skill }}{{ isGone ? " (not there)" : "" }}</span>
        </label>
        <small class="dim">
          What it reads about only when it needs it. <a :href="addressOf('files')">See what they say</a>
        </small>
      </div>
    </fieldset>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div class="chips">
      <button type="submit" class="main" :disabled="!isLoaded || isSaving || !model">
        {{ id ? "Save" : "Create" }}
      </button>
      <button v-if="id" type="button" :disabled="isSaving" @click="remove">Remove</button>
    </div>
    <p v-if="id" class="dim">
      New conversations use what you save here. The others go on as before, until you say in them that they should
      use it. What it may do is changed in all of them, from the next question.
    </p>
  </form>
</template>

<style scoped>
.page {
  display: grid;
  gap: 1rem;
  max-width: 42rem;
  padding: 1.5rem 2rem 4rem;
}
label,
.part {
  display: grid;
  gap: 0.3rem;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
textarea[readonly] {
  color: var(--dim);
}
fieldset {
  display: grid;
  gap: 1rem;
  margin: 0;
  padding: 0.8rem 1rem 1rem;
}
.warn {
  color: var(--warn);
}
</style>
