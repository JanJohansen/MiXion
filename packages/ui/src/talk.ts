// Talking with one agent by a button, outside Chat: what is said begins a session or goes on with
// the latest one, and the answer is read aloud and can be shown (DESIGN 14.11).

import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub } from "@mixion/sdk/vue";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useLists } from "./lists";
import { useSession } from "./session";
import { goesOn, type Last, latestAnswer, latestMessage, readAloudNow } from "./talk-logic";
import { createVoice, type Ask } from "./voice";

/** Shorter than this, the button was only touched. */
const TOUCH_MS = 350;

export type Talk = ReturnType<typeof useTalk>;

export function useTalk(agentId: () => string, nameOf: () => string) {
  const { objects, offers } = useLists();
  const voice = createVoice(useHub(), { objects, offers }, nameOf);
  onScopeDispose(() => void voice.close());

  const last = shallowRef<Last | null>(null);
  const { session, harness, manager, entries, writing, status, error, requests, isBusy, open } = useSession(() => last.value?.session ?? "");
  // An answer that took long, or that somebody asked for in Chat, also counts.
  watch(isBusy, () => last.value && (last.value = { ...last.value, time: Date.now() }));

  const problem = ref("");
  const heard = ref("");
  const isHeld = ref(false);
  const isSending = ref(false);
  /** Somebody has asked for a new session, and not said anything yet. */
  const isNew = ref(false);
  /** The latest message was sent with this button, and the answer is not followed somewhere else. */
  const isHere = ref(false);
  const message = computed(() => latestMessage(entries.value));
  // Somebody else can go on with the session, such as in Chat.
  watch(
    () => message.value?.id,
    () => {
      if (!message.value || message.value.text === said) return;
      isHere.value = false;
      heard.value = "";
    },
  );
  let pressedAt = 0;
  /** The latest message that was sent with this button. */
  let said = "";

  async function isAloud(agent: string): Promise<boolean> {
    const about = objects.value.get(agent)?.object as unknown as RemoteObject<DefinitionOf<"Agent@1">> | undefined;
    const [own, ofAgent] = await Promise.all([session.value?.ins.readAloud.get(), about?.ins.readAloud.get()]);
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
        const { id } = session.value;
        const working = await open();
        if (await isAloud(agent)) await read(id);
        await working.calls.send({ text });
        return;
      }
      last.value = null;
      if (!manager.value) throw new Error("The program of the app Chat is not running");
      const aloud = await isAloud(agent);
      const { session: id } = await manager.value.calls.start({ agent, text });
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
  const asked = computed(() => Object.entries(requests.value).map(([id, request]) => ({ id, ...request })));
  const answer = computed(() => (isListening.value ? "" : latestAnswer(entries.value, writing.value)));

  return {
    station,
    /** What was heard, which the answer is for. */
    heard,
    answer,
    asked,
    /** Its id, for a link to Chat. */
    session: computed(() => session.value?.id ?? ""),
    isThere: voice.isThere,
    /** Not while something is on its way to the session that is shown. */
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
      if (isNew.value) return "What you say next begins a new session";
      if (status.value === "loading") return "The model is starting…";
      return status.value === "working" && !answer.value ? "Thinking…" : "";
    }),
    problem: computed(() => problem.value || voice.problem.value || (isHere.value && status.value === "error" ? error.value : "") || ""),

    press(): void {
      problem.value = "";
      heard.value = "";
      isNew.value = false;
      pressedAt = Date.now();
      isHeld.value = true;
      const interrupt = () => void (isBusy.value && harness.value?.calls.stop().catch(() => {}));
      void voice.press(ask, interrupt);
    },
    release(): void {
      isHeld.value = false;
      voice.release();
      if (Date.now() - pressedAt < TOUCH_MS) problem.value = "Hold the button while you speak";
    },
    hush: voice.hush,
    /** The session is opened in Chat. The voice goes on. */
    handOver(): void {
      isHere.value = false;
    },
    /** What is said next begins a new session. The one before is still in Chat. */
    renew(): void {
      voice.leave();
      last.value = null;
      heard.value = "";
      problem.value = "";
      isNew.value = true;
    },
    async reply(request: string, answer: string): Promise<void> {
      problem.value = "";
      await harness.value?.calls.reply({ request, answer }).catch((error: Error) => (problem.value = error.message));
    },
  };
}
