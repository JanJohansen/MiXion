<script setup lang="ts">
// A new conversation. The first time, an agent must be made first.
import { readAloudNow } from "@mixion/ui/talk-logic";
import { computed, ref, watch } from "vue";
import AgentForm from "./AgentForm.vue";
import Composer from "./Composer.vue";
import { addressOf, usualLevel } from "./logic";
import { useDrafts } from "./pictures";
import ReadAloudButton from "./ReadAloudButton.vue";
import { latestAgent, useAgent, useChat, useModel } from "./store";
import ThinkingSelect from "./ThinkingSelect.vue";
import { type Ask, useVoice } from "./voice";
import VoiceButton from "./VoiceButton.vue";
import VoiceStatus from "./VoiceStatus.vue";

/** The flow that somebody wants help with. The flow editor has a link for that. */
const { flow = "" } = defineProps<{ flow?: string }>();
const { agents, manager, isOnline, objects, types } = useChat();
const chosen = ref(latestAgent.get());
const agent = computed(() => agents.value.find(({ id }) => id === chosen.value) ?? agents.value[0]);

const name = computed(() => objects.value.get(flow)?.descriptor.name);
const begun = computed(() => (flow && name.value ? `Help me change the flow "${name.value}" (${flow}): ` : ""));
/** Those that may make drafts of flows. Null until it is known. */
const helpers = ref<string[] | null>(null);
watch(
  () => (flow ? agents.value : []),
  async (all) => {
    if (!flow) return;
    const may = await Promise.all(
      all.map(async ({ id, object }) => {
        const value = await Promise.resolve().then(() => (object as any).port("ins.flows").get()).catch(() => "off");
        return value === "draft" ? [id] : [];
      }),
    );
    helpers.value = may.flat();
    if (!helpers.value.includes(chosen.value)) chosen.value = helpers.value[0] ?? chosen.value;
  },
  { immediate: true },
);
const cannotHelp = computed(() => agent.value && helpers.value && !helpers.value.includes(agent.value.id));

// --- How it is answered, which the conversation then remembers ---

const { model, thinking: usual, readAloud: ofAgent } = useAgent(() => agent.value?.id);
const about = useModel(() => model.value);
/** An earlier version of the server behind the page knows only the text. */
const canChoose = computed(() => "pictures" in (types.value.get("SessionManager@1")?.calls.start?.args ?? {}));
const thinking = ref("");
const own = ref<"agent" | "always" | "never">("agent");
const readAloud = computed(() => readAloudNow(own.value, ofAgent.value));
const { drafts, add, remove, sendWith } = useDrafts();
watch(
  () => agent.value?.id,
  () => (thinking.value = ""),
);

const { leave, read: readTyped } = useVoice();
async function start(text: string, readSpoken?: (session: string) => Promise<void>) {
  const isRead = readAloud.value === "always" || (readSpoken && readAloud.value !== "never");
  if (!isRead) leave();
  const { id } = agent.value!;
  const { session } = await sendWith((pictures) =>
    manager.value!.calls.start({
      agent: id,
      text,
      ...(pictures.length > 0 && { pictures }),
      ...(thinking.value && { thinking: thinking.value }),
      ...(own.value !== "agent" && { readAloud: own.value }),
    }),
  );
  if (isRead) await (readSpoken ?? readTyped)(session);
  latestAgent.set(id);
  location.hash = addressOf("session", session);
}
const ask: Ask = (text, read) => start(text, read);
</script>

<template>
  <AgentForm v-if="isOnline && !agent" id="" is-first />
  <section v-else class="start">
    <h1>New conversation</h1>
    <label v-if="agent">
      With
      <select :value="agent.id" @change="chosen = ($event.target as HTMLSelectElement).value">
        <option v-for="{ id, descriptor } in agents" :key="id" :value="id">{{ descriptor.name }}</option>
      </select>
    </label>
    <p v-if="agent && cannotHelp" class="dim">
      {{ agent.descriptor.name }} may not change flows. Choose “See them, and make drafts” under Flows in
      <a :href="addressOf('agent', agent.id)">its settings</a>.
    </p>
    <VoiceStatus />
    <Composer v-if="agent" :key="begun" :begun :send="(text) => start(text)" :disabled="!isOnline" :drafts :can-see="canChoose && about.canSee" :add-pictures="add" @remove="(draft) => remove([draft])">
      <template #tools>
        <ThinkingSelect v-if="canChoose && about.levels.length > 0" v-model="thinking" :levels="about.levels" :usual="usualLevel(usual ?? '', about.levels)" aria-label="How much it thinks" />
      </template>
      <ReadAloudButton v-if="canChoose" :now="readAloud" :disabled="!isOnline" @choose="own = $event" />
      <VoiceButton :ask :disabled="!isOnline" />
    </Composer>
  </section>
</template>

<style scoped>
.start {
  display: grid;
  gap: 1rem;
  max-width: 46rem;
  margin: 25vh auto 0;
  padding: 0 1.5rem;
}
</style>
