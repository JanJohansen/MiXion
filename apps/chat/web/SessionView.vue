<script setup lang="ts">
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import type { SessionEntry } from "@mixion/agent/entries";
import { useHub, useValue } from "@mixion/sdk/vue";
import { useSession } from "@mixion/ui/session";
import { itemsOf } from "@mixion/ui/session-logic";
import { readAloudNow } from "@mixion/ui/talk-logic";
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import Composer from "./Composer.vue";
import { addressOf, KEEP_DAYS, keepChoiceOf, keepFrom, nameOfSender, usualLevel } from "./logic";
import MessageView from "./MessageView.vue";
import { useDrafts } from "./pictures";
import ReadAloudButton from "./ReadAloudButton.vue";
import RequestView from "./RequestView.vue";
import { useAgent, useChat, useModel } from "./store";
import ThinkingSelect from "./ThinkingSelect.vue";
import ToolView from "./ToolView.vue";
import { type Ask, useVoice } from "./voice";
import VoiceButton from "./VoiceButton.vue";
import VoiceStatus from "./VoiceStatus.vue";

const { id } = defineProps<{ id: string }>();
const { objects, types, agents } = useChat();
const hub = useHub();
const item = computed(() => objects.value.get(id));
const isOnline = computed(() => item.value?.descriptor.online ?? false);
const { session, harness, manager, entries, hasEarlier, loadEarlier, writing, status, error, requests, queued, speed, isBusy, isAway, open } = useSession(() => id);

const { value: usage } = useValue(() => session.value?.outs.usage);
const { value: keep } = useValue(() => session.value?.ins.keep);
const { value: keepDays } = useValue(() => session.value?.ins.keepDays);
const { value: agent } = useValue(() => session.value?.ins.agent);
const { model, thinking: usual, readAloud: ofAgent } = useAgent(() => agent.value);
const nameOf = (id: string) => objects.value.get(id)?.descriptor.name ?? id;

/** Long texts that somebody has asked for, instead of the shortened ones. */
const whole = shallowRef(new Map<string, SessionEntry>());
const items = computed(() => {
  const all = entries.value.map((entry) => ({ ...entry, ...whole.value.get(entry.id), turn: entry.turn }));
  const shown = itemsOf(all, writing.value, new Set(Object.keys(requests.value)));
  // The latest error is shown with what can be done about it.
  return status.value === "error" && shown.at(-1)?.kind === "error" ? shown.slice(0, -1) : shown;
});
const isAnswering = computed(() => isBusy.value && writing.value !== null);
const keepChoice = computed(() => keepChoiceOf(keep.value ?? false, keepDays.value));

// --- The end stays in sight, unless somebody has scrolled up to read ---

const scroller = ref<HTMLElement>();
let isAtEnd = true;
function onScroll() {
  const { scrollHeight = 0, scrollTop = 0, clientHeight = 0 } = scroller.value ?? {};
  isAtEnd = scrollHeight - scrollTop - clientHeight < 60;
}
watch([items, requests, queued, status], async () => {
  if (!isAtEnd) return;
  await nextTick();
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
});
/** What somebody reads stays where it is. */
async function showEarlier() {
  const { scrollHeight = 0, scrollTop = 0 } = scroller.value ?? {};
  await loadEarlier();
  await nextTick();
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight - scrollHeight + scrollTop });
}

// --- What somebody can do ---

const failure = ref("");
async function attempt(action: () => Promise<unknown> | undefined) {
  failure.value = "";
  try {
    await action();
  } catch (error) {
    failure.value = (error as Error).message;
  }
}
/** The whole of an entry, and of the result if it is a tool call. */
const loadAll = (id: string) =>
  attempt(async () => {
    const result = entries.value.find(({ toolResult }) => toolResult?.toolCall === id);
    const found = new Map(whole.value);
    for (const entry of [id, ...(result ? [result.id] : [])]) {
      let text = "";
      for (let isLast = false; !isLast; ) {
        const next = await manager.value!.calls.whole({ session: session.value!.id, entry, at: text.length });
        text += next.part;
        isLast = next.isLast;
      }
      found.set(entry, { ...JSON.parse(text), isShortened: false });
    }
    whole.value = found;
  });

const { drafts, add, remove: removeDrafts, sendWith } = useDrafts();
const about = useModel(() => model.value);
const load = (name: string) => manager.value!.calls.picture({ session: id, name });

const { value: thinking } = useValue(() => session.value?.ins.thinking);
const { value: ownReadAloud } = useValue(() => session.value?.ins.readAloud);
const readAloud = computed(() => readAloudNow(ownReadAloud.value, ofAgent.value));

const { leave, read: readTyped, say, isThere: canRead } = useVoice();
/** The harness can be another one than before, so it is found each time. */
async function post(text: string, follow: (() => Promise<void>) | null) {
  isAtEnd = true;
  const { calls } = await open();
  if (follow) await follow();
  else leave(id);
  await sendWith((pictures) => calls.send({ text, ...(pictures.length > 0 && { pictures }) }));
}
const send = (text: string) => post(text, readAloud.value === "always" ? () => readTyped(id) : null);
const ask: Ask = (text, read) => post(text, readAloud.value === "never" ? null : () => read(id));
const retry = () => attempt(async () => (await open()).calls.retry());

/** Somebody who begins to speak seldom wants the rest of the answer. */
const interrupt = () => {
  if (isBusy.value) void attempt(() => harness.value?.calls.stop());
};

const provider = computed(() => objects.value.get(model.value?.provider ?? ""));
const { value: warning } = useValue(
  () => (provider.value?.object as RemoteObject<DefinitionOf<"ModelProvider@1">> | undefined)?.outs.warning,
);
/** The model provider may have been turned off by somebody, and be able to start by itself. */
const modeOfProvider = computed(() => {
  const mode = types.value.get(provider.value?.descriptor.type ?? "")?.ins.mode;
  const canStart = mode?.type === "enum" && mode.options.includes("off") && mode.options.includes("auto");
  return canStart ? provider.value!.object.port("ins.mode") : undefined;
});
const { value: mode } = useValue(() => modeOfProvider.value);
const startModel = () =>
  attempt(async () => {
    await modeOfProvider.value!.set("auto");
    await (await open()).calls.retry();
  });

const isRenaming = ref(false);
const title = ref("");
const titleField = ref<HTMLInputElement>();
async function startRename() {
  title.value = item.value!.descriptor.name;
  isRenaming.value = true;
  await nextTick();
  titleField.value?.select();
}
function rename() {
  if (!isRenaming.value) return;
  isRenaming.value = false;
  const name = title.value.trim();
  if (name && name !== item.value?.descriptor.name) void attempt(() => manager.value?.calls.rename({ session: id, name }));
}
const chooseKeep = (choice: string) =>
  attempt(() => {
    const { ins } = session.value!;
    const { keep, keepDays } = keepFrom(choice);
    return Promise.all([ins.keep.set(keep), ins.keepDays.set(keepDays)]);
  });
function remove() {
  if (!confirm("Remove this session? It cannot be brought back.")) return;
  void attempt(async () => {
    await hub.removeObject(id);
    location.hash = addressOf("new");
  });
}
</script>

<template>
  <p v-if="!item" class="gone dim">This session is not there.</p>
  <article v-else class="session">
    <header>
      <div class="title">
        <input
          v-if="isRenaming"
          ref="titleField"
          v-model="title"
          type="text"
          aria-label="Title"
          @keydown.enter="rename"
          @keydown.esc="isRenaming = false"
          @blur="rename"
        />
        <h1 v-else :title="item.descriptor.name">{{ item.descriptor.name }}</h1>
        <small class="dim">
          <a v-if="agent" :href="addressOf('agent', agent)">{{ nameOf(agent) }}</a>
          <template v-if="provider"> · {{ provider.descriptor.name }}</template>
          <template v-if="model?.name"> · {{ model.name }}</template>
          <template v-if="usage?.output"> · {{ (usage.input + usage.output).toLocaleString() }} tokens</template>
          <template v-if="speed"> · {{ speed < 10 ? speed : Math.round(speed) }} tokens/s</template>
        </small>
      </div>
      <div class="chips">
        <select
          v-if="!harness?.descriptor.internal && (agents.length > 1 || !agents.some(({ id }) => id === agent))"
          :value="agent ?? ''"
          :disabled="!isOnline"
          aria-label="Agent"
          title="The agent that answers, from the next turn"
          @change="attempt(() => session!.ins.agent.set(($event.target as HTMLSelectElement).value))"
        >
          <option v-if="!agents.some(({ id }) => id === agent)" :value="agent ?? ''" disabled>Choose an agent</option>
          <option v-for="{ id: key, descriptor } in agents" :key="key" :value="key">{{ descriptor.name }}</option>
        </select>
        <select
          :value="keepChoice"
          :disabled="!isOnline"
          aria-label="Keep"
          title="How long this session is kept after it was used last"
          @change="chooseKeep(($event.target as HTMLSelectElement).value)"
        >
          <option value="usual">Kept as usual</option>
          <option v-for="days in KEEP_DAYS" :key="days" :value="String(days)">Kept {{ days === 1 ? "1 day" : `${days} days` }}</option>
          <option v-if="!['usual', 'always', ...KEEP_DAYS.map(String)].includes(keepChoice)" :value="keepChoice">Kept {{ keepChoice }} days</option>
          <option value="always">Always kept</option>
        </select>
        <button type="button" class="quiet" :disabled="!isOnline" @click="startRename">Rename</button>
        <button type="button" class="quiet" @click="remove">Remove</button>
      </div>
    </header>
    <div ref="scroller" class="messages" @scroll="onScroll">
      <div class="inner">
        <button v-if="hasEarlier" type="button" class="quiet earlier" @click="attempt(showEarlier)">Show earlier entries</button>
        <template v-for="entry in items" :key="entry.id">
          <MessageView
            v-if="entry.kind === 'message' || entry.kind === 'answer'"
            :item="entry"
            :sender="entry.kind === 'message' ? nameOfSender(entry.by, hub.uid, nameOf) : ''"
            :load
            :load-all="entry.kind === 'answer' && entry.isShortened ? () => loadAll(entry.id) : undefined"
            :is-online
            :can-read
            @read="say(entry.text)"
          />
          <ToolView
            v-else-if="entry.kind === 'toolCall'"
            :title="entry.title"
            :status="entry.status"
            :input="entry.input"
            :output="entry.output"
            :load-all="entry.isShortened ? () => loadAll(entry.id) : undefined"
          />
          <details v-else-if="entry.kind === 'request'" class="past">
            <summary>
              {{ entry.title }}
              {{ entry.answer === null ? "Nobody answered." : entry.answer || "No answer" }}
              <template v-if="entry.answer !== null && nameOfSender(entry.by, hub.uid, nameOf)">({{ nameOfSender(entry.by, hub.uid, nameOf) }})</template>
            </summary>
            <pre v-if="entry.text">{{ entry.text }}</pre>
          </details>
          <details v-else-if="entry.kind === 'text'" class="past">
            <summary>{{ entry.title }}</summary>
            <pre>{{ entry.text }}</pre>
            <button v-if="entry.isShortened" type="button" class="quiet" @click="loadAll(entry.id)">Show all of it</button>
          </details>
          <p v-else-if="entry.kind === 'error'" class="warn">{{ entry.text }}</p>
          <p v-else class="dim">{{ entry.name }}</p>
        </template>
        <RequestView
          v-for="(request, key) in requests"
          :key="key"
          :request
          :reply="(answer) => harness!.calls.reply({ request: String(key), answer })"
        />
        <p v-if="isBusy && !isAnswering && status !== 'waiting'" class="dim" role="status">
          {{ status === "loading" ? "Waiting for the model to start…" : "Thinking…" }}
        </p>
        <div v-if="status === 'error'" class="error">
          <p class="problem" role="alert">{{ error }}</p>
          <div v-if="isOnline" class="chips">
            <button v-if="mode === 'off'" type="button" class="main" @click="startModel">
              Let {{ provider?.descriptor.name }} start when it is needed
            </button>
            <button type="button" @click="retry">Try again</button>
          </div>
        </div>
        <p v-for="({ text, pictures = [] }, index) in queued" :key="index" class="queued">
          <small v-if="pictures.length > 0">(with {{ pictures.length === 1 ? "a picture" : `${pictures.length} pictures` }}) </small>{{ text }}
        </p>
      </div>
    </div>
    <footer>
      <p v-if="warning" class="warn">{{ provider?.descriptor.name }}: {{ warning }}.</p>
      <p v-if="!isOnline" class="warn">The program of the app Chat is not running, so this session can only be read.</p>
      <p v-else-if="isAway" class="warn">The plugin of this session's harness is not running.</p>
      <p v-if="failure" class="problem" role="alert">{{ failure }}</p>
      <VoiceStatus />
      <Composer :send :disabled="!isOnline" :drafts :can-see="about.canSee" :add-pictures="add" @remove="(draft) => removeDrafts([draft])">
        <template #tools>
          <ThinkingSelect
            v-if="about.levels.length > 0"
            :model-value="thinking ?? ''"
            :levels="about.levels"
            :usual="usualLevel(usual ?? '', about.levels)"
            :disabled="!isOnline"
            aria-label="How much it thinks"
            @update:model-value="(level) => attempt(() => session!.ins.thinking.set(level))"
          />
        </template>
        <button v-if="isBusy" type="button" @click="attempt(() => harness!.calls.stop())">Stop</button>
        <ReadAloudButton
          :now="readAloud"
          :session="id"
          :disabled="!isOnline"
          @choose="(value) => attempt(() => session!.ins.readAloud.set(value))"
        />
        <VoiceButton :ask :interrupt :disabled="!isOnline" />
      </Composer>
    </footer>
  </article>
</template>

<style scoped>
.gone {
  padding: 2rem;
}
.session {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: 100%;
}
header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 1rem;
  align-items: center;
  padding: 0.7rem 1.5rem;
  border-bottom: 1px solid var(--line);
}
/* When there is no room for the choices beside it, they come below. */
.title {
  flex: 1 1 15rem;
  min-width: 0;
}
.title input {
  width: 100%;
}
h1 {
  overflow: hidden;
  font-size: 1.05rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.messages {
  overflow-y: auto;
}
.inner,
footer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  max-width: 50rem;
  margin: 0 auto;
  padding: 1.2rem 1.5rem;
}
.inner {
  gap: 1.2rem;
}
footer {
  gap: 0.6rem;
  padding-top: 0.4rem;
}
.error {
  display: grid;
  gap: 0.5rem;
}
.past {
  color: var(--dim);
  font-size: 0.88rem;
}
.past summary {
  cursor: pointer;
}
.earlier {
  justify-self: center;
}
.queued {
  justify-self: end;
  max-width: 85%;
  padding: 0.55rem 0.9rem;
  border: 1px dashed var(--line);
  border-radius: 0.9rem;
  color: var(--dim);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.warn {
  color: var(--warn);
}
@media (max-width: 50rem) {
  header,
  .inner,
  footer {
    padding-inline: 1rem;
  }
}
</style>
