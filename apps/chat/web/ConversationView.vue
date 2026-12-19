<script setup lang="ts">
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub, useValue } from "@mixion/sdk/vue";
import { readAloudNow } from "@mixion/ui/talk-logic";
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import Composer from "./Composer.vue";
import { addPiece, addressOf, mergeSaved, type Messages, type Piece, usualLevel } from "./logic";
import MessageView from "./MessageView.vue";
import { useDrafts } from "./pictures";
import ReadAloudButton from "./ReadAloudButton.vue";
import RequestView from "./RequestView.vue";
import { useAgent, useChat, useHas, useModel } from "./store";
import ThinkingSelect from "./ThinkingSelect.vue";
import ToolView from "./ToolView.vue";
import { type Ask, useVoice } from "./voice";
import VoiceButton from "./VoiceButton.vue";
import VoiceStatus from "./VoiceStatus.vue";

const { id } = defineProps<{ id: string }>();
const { objects, types } = useChat();
const hub = useHub();
const item = computed(() => objects.value.get(id));
const isOnline = computed(() => item.value?.descriptor.online ?? false);
const session = computed(() => item.value?.object as RemoteObject<DefinitionOf<"Session@1">> | undefined);

const { value: state } = useValue(() => session.value?.outs.state);
const { value: problem } = useValue(() => session.value?.outs.problem);
const { value: uses } = useValue(() => session.value?.outs.uses);
const { value: requests } = useValue(() => session.value?.outs.requests);
const { value: queued } = useValue(() => session.value?.outs.queued);
const { value: definition } = useValue(() => session.value?.outs.definition);
const { value: outdated } = useValue(() => session.value?.outs.outdated);
const { value: usage } = useValue(() => session.value?.outs.usage);
const { value: speed } = useValue(() => session.value?.outs.speed);
const { value: keep } = useValue(() => session.value?.ins.keep);
const { value: agent } = useValue(() => session.value?.ins.agent);
const isBusy = computed(() => isOnline.value && ["loading", "working", "waiting"].includes(state.value ?? ""));

const messages = shallowRef<Messages>({});
watch(
  session,
  (session, _, onCleanup) => {
    if (!session) return;
    const stops = [
      session.outs.messages.subscribe((saved) => {
        messages.value = mergeSaved(messages.value, (saved ?? {}) as Messages);
      }),
      session.events.piece.subscribe((piece) => {
        messages.value = addPiece(messages.value, piece as Piece);
      }),
    ];
    onCleanup(() => stops.forEach((stop) => stop()));
  },
  { immediate: true },
);
const latest = computed(() => Object.keys(messages.value).at(-1) ?? "");
const isAnswering = computed(() => isBusy.value && messages.value[latest.value]?.role === "assistant");

// --- The end stays in sight, unless somebody has scrolled up to read ---

const scroller = ref<HTMLElement>();
let isAtEnd = true;
function onScroll() {
  const { scrollHeight = 0, scrollTop = 0, clientHeight = 0 } = scroller.value ?? {};
  isAtEnd = scrollHeight - scrollTop - clientHeight < 60;
}
watch([messages, uses, requests, queued, state, outdated], async () => {
  if (!isAtEnd) return;
  await nextTick();
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
});

// --- What somebody can do ---

const failure = ref("");
async function attempt(action: (session: RemoteObject<DefinitionOf<"Session@1">>) => Promise<unknown>) {
  failure.value = "";
  try {
    await action(session.value!);
  } catch (error) {
    failure.value = (error as Error).message;
  }
}
const has = useHas(() => id);
const { drafts, add, remove: removeDrafts, sendWith } = useDrafts();
const about = useModel(() => definition.value?.model);
const canSee = computed(() => has("calls", "picture") && about.value.canSee);
const load = (name: string) => session.value!.calls.picture({ name });
const { value: queuedPictures } = useValue(() => (has("outs", "queuedPictures") ? session.value?.outs.queuedPictures : undefined));

const { value: thinking } = useValue(() => (has("ins", "thinking") ? session.value?.ins.thinking : undefined));
const { value: ownReadAloud } = useValue(() => (has("ins", "readAloud") ? session.value?.ins.readAloud : undefined));
const { readAloud: ofAgent } = useAgent(() => agent.value);
const readAloud = computed(() => readAloudNow(ownReadAloud.value, ofAgent.value));

const { leave, read: readTyped, say, isThere: canRead } = useVoice();
const post = (text: string) =>
  sendWith((pictures) => session.value!.calls.send({ text, ...(pictures.length > 0 && { pictures }) }));
const send = async (text: string) => {
  isAtEnd = true;
  if (readAloud.value === "always") await readTyped(id);
  else leave(id);
  return post(text);
};
const ask: Ask = async (text, read) => {
  isAtEnd = true;
  if (readAloud.value === "never") leave(id);
  else await read(id);
  await post(text);
};

/** Somebody who begins to speak seldom wants the rest of the answer. */
const interrupt = () => {
  if (isBusy.value) void attempt(({ calls }) => calls.stop());
};

const provider = computed(() => objects.value.get(definition.value?.model.provider ?? ""));
const { value: warning } = useValue(
  () => (provider.value?.object as RemoteObject<DefinitionOf<"ModelProvider@1">> | undefined)?.outs.warning,
);
/** The model server may have been turned off by somebody, and be able to start by itself. */
const modeOfProvider = computed(() => {
  const mode = types.value.get(provider.value?.descriptor.type ?? "")?.ins.mode;
  const canStart = mode?.type === "enum" && mode.options.includes("off") && mode.options.includes("auto");
  return canStart ? provider.value!.object.port("ins.mode") : undefined;
});
const { value: mode } = useValue(() => modeOfProvider.value);
const startModel = () =>
  attempt(async ({ calls }) => {
    await modeOfProvider.value!.set("auto");
    await calls.retry();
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
  if (name && name !== item.value?.descriptor.name) void attempt(({ calls }) => calls.rename({ name }));
}
function remove() {
  if (!confirm("Remove this conversation? It cannot be brought back.")) return;
  void attempt(async () => {
    await hub.removeObject(id);
    location.hash = addressOf("new");
  });
}
</script>

<template>
  <p v-if="!item" class="gone dim">This conversation is not there.</p>
  <article v-else class="conversation">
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
          <a v-if="agent" :href="addressOf('agent', agent)">{{ definition?.name }}</a>
          <template v-if="provider"> · {{ provider.descriptor.name }}</template>
          <template v-if="definition?.model.name"> · {{ definition.model.name }}</template>
          <template v-if="usage?.output"> · {{ (usage.input + usage.output).toLocaleString() }} tokens</template>
          <template v-if="speed"> · {{ speed < 10 ? speed : Math.round(speed) }} tokens/s</template>
        </small>
      </div>
      <div class="chips">
        <label>
          <input
            type="checkbox"
            :checked="keep === true"
            :disabled="!isOnline"
            @change="attempt(({ ins }) => ins.keep.set(!keep))"
          />
          Keep
        </label>
        <button type="button" class="quiet" :disabled="!isOnline" @click="startRename">Rename</button>
        <button type="button" class="quiet" @click="remove">Remove</button>
      </div>
    </header>
    <div ref="scroller" class="messages" @scroll="onScroll">
      <div class="inner">
        <template v-for="(message, key) in messages" :key="key">
          <ToolView v-if="message.role === 'tool'" :text="message.text" :use="uses?.[key]" />
          <MessageView
            v-else
            :message
            :load
            :is-online
            :can-read
            :is-writing="isAnswering && key === latest"
            @read="say(message.text ?? '')"
          />
        </template>
        <template v-if="isOnline">
          <RequestView
            v-for="(request, key) in requests ?? {}"
            :key="key"
            :request
            :reply="(answer) => session!.calls.reply({ request: String(key), answer })"
          />
        </template>
        <p v-if="isBusy && !isAnswering && state !== 'waiting'" class="dim" role="status">
          {{ state === "loading" ? "Waiting for the model to start…" : "Thinking…" }}
        </p>
        <div v-if="state === 'failed'" class="failed">
          <p class="problem" role="alert">{{ problem }}</p>
          <div v-if="isOnline" class="chips">
            <button v-if="mode === 'off'" type="button" class="main" @click="startModel">
              Let {{ provider?.descriptor.name }} start when it is needed
            </button>
            <button type="button" @click="attempt(({ calls }) => calls.retry())">Try again</button>
          </div>
        </div>
        <p v-for="(text, index) in queued ?? []" :key="index" class="queued">
          <small v-if="queuedPictures?.[index]?.length">(with {{ queuedPictures[index].length === 1 ? "a picture" : `${queuedPictures[index].length} pictures` }}) </small>{{ text }}
        </p>
      </div>
    </div>
    <footer>
      <div v-if="outdated" class="chips">
        <span class="dim">The agent has been changed since this conversation began.</span>
        <button type="button" :disabled="isBusy" @click="attempt(({ calls }) => calls.update())">
          Use it as it is now
        </button>
      </div>
      <p v-if="warning" class="warn">{{ provider?.descriptor.name }}: {{ warning }}.</p>
      <p v-if="!isOnline" class="warn">What runs this conversation is not running, so it can only be read.</p>
      <p v-if="failure" class="problem" role="alert">{{ failure }}</p>
      <VoiceStatus />
      <Composer :send :disabled="!isOnline" :drafts :can-see :add-pictures="add" @remove="(draft) => removeDrafts([draft])">
        <template #tools>
          <ThinkingSelect
            v-if="has('ins', 'thinking') && about.levels.length > 0"
            :model-value="thinking ?? ''"
            :levels="about.levels"
            :usual="usualLevel(definition?.thinking ?? '', about.levels)"
            :disabled="!isOnline"
            aria-label="How much it thinks"
            @update:model-value="(level) => attempt(({ ins }) => ins.thinking.set(level))"
          />
        </template>
        <button v-if="isBusy" type="button" @click="attempt(({ calls }) => calls.stop())">Stop</button>
        <ReadAloudButton
          v-if="has('ins', 'readAloud')"
          :now="readAloud"
          :session="id"
          :disabled="!isOnline"
          @choose="(value) => attempt(({ ins }) => ins.readAloud.set(value))"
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
.conversation {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: 100%;
}
header {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  align-items: center;
  padding: 0.7rem 1.5rem;
  border-bottom: 1px solid var(--line);
}
.title {
  flex: 1;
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
.failed {
  display: grid;
  gap: 0.5rem;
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
