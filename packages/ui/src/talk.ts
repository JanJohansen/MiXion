// Talking with one agent by a button, outside Chat: what is said begins a conversation or goes on with
// the latest one, and the answer is read aloud and can be shown (DESIGN 14.11).

import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub, useValue } from "@mixion/sdk/vue";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useLists } from "./lists";
import { goesOn, type Last, latestAnswer, latestQuestion, readAloudNow } from "./talk-logic";
import { createVoice, type Ask } from "./voice";

/** Shorter than this, the button was only touched. */
const TOUCH_MS = 350;

export type Talk = ReturnType<typeof useTalk>;

export function useTalk(agentId: () => string, nameOf: () => string) {
  const { objects, offers, isA } = useLists();
  const voice = createVoice(useHub(), { objects, offers }, nameOf);
  onScopeDispose(() => void voice.close());

  const objectOf = <T extends string>(id: string) => {
    const item = objects.value.get(id);
    return item?.descriptor.online ? (item.object as unknown as RemoteObject<DefinitionOf<T>>) : undefined;
  };
  const last = shallowRef<Last | null>(null);
  const session = computed(() => objectOf<"Session@1">(last.value?.session ?? ""));
  const { value: state } = useValue(() => session.value?.outs.state);
  const { value: failure } = useValue(() => session.value?.outs.problem);
  const { value: messages } = useValue(() => session.value?.outs.messages);
  const { value: requests } = useValue(() => session.value?.outs.requests);
  const isBusy = computed(() => ["loading", "working", "waiting"].includes(state.value ?? ""));
  // An answer that took long, or that somebody asked for in Chat, also counts.
  watch(isBusy, () => last.value && (last.value = { ...last.value, time: Date.now() }));

  const problem = ref("");
  const heard = ref("");
  const isHeld = ref(false);
  const isSending = ref(false);
  /** Somebody has asked for a new conversation, and not said anything yet. */
  const isNew = ref(false);
  /** The latest question was asked with this button, and the answer is not followed somewhere else. */
  const isHere = ref(false);
  const question = computed(() => latestQuestion(messages.value));
  // Somebody else can go on with the conversation, such as in Chat.
  watch(
    () => question.value?.id,
    () => {
      if (!question.value || question.value.text === said) return;
      isHere.value = false;
      heard.value = "";
    },
  );
  let pressedAt = 0;
  /** The latest question that was asked with this button. */
  let said = "";

  async function isAloud(agent: string): Promise<boolean> {
    const [own, ofAgent] = await Promise.all([session.value?.ins.readAloud.get(), objectOf<"Agent@1">(agent)?.ins.readAloud.get()]);
    return readAloudNow(own, ofAgent) !== "never";
  }
  const ask: Ask = async (text, read) => {
    heard.value = text;
    said = text.trim();
    isHere.value = true;
    isSending.value = true;
    try {
      const agent = agentId();
      if (session.value && goesOn(last.value, agent, Date.now())) {
        last.value = { ...last.value!, time: Date.now() };
        if (await isAloud(agent)) await read(session.value.id);
        await session.value.calls.send({ text });
        return;
      }
      last.value = null;
      const manager = [...objects.value.values()].find(({ descriptor }) => descriptor.online && isA(descriptor.type, "SessionManager@1"));
      if (!manager) throw new Error("The program of the app Chat is not running");
      const aloud = await isAloud(agent);
      const { calls } = manager.object as unknown as RemoteObject<DefinitionOf<"SessionManager@1">>;
      const { session: id } = await calls.start({ agent, text });
      last.value = { session: id, agent, time: Date.now() };
      if (aloud) await read(id);
    } finally {
      isSending.value = false;
    }
  };

  const station = computed(() => voice.line.value?.station.state ?? null);
  const isListening = computed(
    () => isHeld.value || isSending.value || station.value?.isTalking || (voice.line.value?.state.ear ?? "idle") !== "idle",
  );
  const asked = computed(() => Object.entries(requests.value ?? {}).map(([id, request]) => ({ id, ...request })));
  const answer = computed(() => (isListening.value ? "" : latestAnswer(messages.value)));

  return {
    station,
    /** What was heard, which the answer is for. */
    heard,
    answer,
    asked,
    /** Its id, for a link to Chat. */
    session: computed(() => session.value?.id ?? ""),
    isThere: voice.isThere,
    /** Not while something is on its way to the conversation that is shown. */
    canRenew: computed(() => session.value !== undefined && !isListening.value),
    isSpeaking: computed(() => (voice.line.value?.state.mouth ?? "idle") !== "idle"),
    /** Something happens with what was asked here, or somebody is asked for something. */
    isActive: computed(
      () => isListening.value || (isHere.value && (isBusy.value || asked.value.length > 0 || (voice.line.value?.state.mouth ?? "idle") !== "idle")),
    ),
    isHere,
    status: computed(() => {
      if (station.value?.isTalking) return "Speak now";
      if (isHeld.value) return "Wait…";
      if (isListening.value) return "Writing what you said…";
      if (isNew.value) return "What you say next begins a new conversation";
      if (state.value === "loading") return "The model is starting…";
      return state.value === "working" && !answer.value ? "Thinking…" : "";
    }),
    problem: computed(() => problem.value || voice.problem.value || (isHere.value && state.value === "failed" ? failure.value : "") || ""),

    press(): void {
      problem.value = "";
      heard.value = "";
      isNew.value = false;
      pressedAt = Date.now();
      isHeld.value = true;
      const interrupt = () => void (isBusy.value && session.value?.calls.stop().catch(() => {}));
      void voice.press(ask, interrupt);
    },
    release(): void {
      isHeld.value = false;
      voice.release();
      if (Date.now() - pressedAt < TOUCH_MS) problem.value = "Hold the button while you speak";
    },
    hush: voice.hush,
    /** The conversation is opened in Chat. The voice goes on. */
    handOver(): void {
      isHere.value = false;
    },
    /** What is said next begins a new conversation. The one before is still in Chat. */
    renew(): void {
      voice.leave();
      last.value = null;
      heard.value = "";
      problem.value = "";
      isNew.value = true;
    },
    async reply(request: string, answer: string): Promise<void> {
      problem.value = "";
      await session.value?.calls.reply({ request, answer }).catch((error: Error) => (problem.value = error.message));
    },
  };
}
