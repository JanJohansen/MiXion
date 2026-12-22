// One microphone and one voice for a page, which are made when they are first used. What is said is
// sent to a session, and the answers are read aloud (DESIGN 14.11).

import type { Hub } from "@mixion/sdk";
import { computed, effectScope, ref, shallowRef, watch } from "vue";
import type { Lists } from "./lists";
import { OtherVoices } from "./one-voice";
import { VoiceLine } from "./voice-line";

/** Sends what was said. It calls `read` with the session before the answer can begin. */
export type Ask = (text: string, read: (session: string) => Promise<void>) => Promise<unknown>;

export type Voice = ReturnType<typeof createVoice>;

export function createVoice(hub: Hub, { objects, offers }: Pick<Lists, "objects" | "offers">, nameOf: () => string) {
  const line = shallowRef<VoiceLine | null>(null);
  const problem = ref("");
  let opening: Promise<VoiceLine> | null = null;
  let isHeld = false;
  let isClosed = false;
  /** From where the button was pressed last, since another session may be shown when the text is ready. */
  let ask: Ask | null = null;
  /** The session that is read aloud. */
  let reading: string | null = null;

  const tell = (error: unknown) => void (problem.value = (error as Error).message);
  const isThere = computed(() => [...offers.value.values()].some(({ type }) => type === "SpeechToText@1"));

  const isSpeaking = computed(() => (line.value?.state.mouth ?? "idle") !== "idle");
  let stopFollowing: (() => void) | null = null;
  let follower: VoiceLine | null = null;
  /** The harness writes the answers, and a session can get another one later. */
  async function follow(line: VoiceLine | null, session: string | null): Promise<void> {
    if (session && session === reading && line === follower && stopFollowing) return;
    reading = session;
    follower = line;
    stopFollowing?.();
    stopFollowing = null;
    if (!session) return line?.read(null);
    await new Promise<void>((resolve, reject) => {
      let isStopped = false;
      const stop = hub.object(session, "Session@1").outs.harness.subscribe((harness) => {
        // While it has none, the harness that it had is gone, and so is the link.
        if (!isStopped) line?.read(harness ? `${harness}#outs.writing` : null).then(resolve, reject);
      });
      stopFollowing = () => {
        isStopped = true;
        stop();
        resolve();
      };
    }).catch((error) => {
      if (follower === line && reading === session) stopFollowing = null; // It can be tried again.
      throw error;
    });
  }
  const hush = () => line.value?.hush();
  function leave(): void {
    hush();
    follow(line.value, null).catch(tell);
  }
  const others = new OtherVoices({ isSpeaking: () => isSpeaking.value, reads: () => reading, hush, leave });
  // It goes on when the part of the page that made it is gone, as the voice does.
  const scope = effectScope(true);
  scope.run(() => watch(isSpeaking, () => others.tell(), { flush: "sync" }));
  const onPageHide = () => others.tell(false);
  window.addEventListener("pagehide", onPageHide);

  const open = (): Promise<VoiceLine> =>
    (opening ??= VoiceLine.open(hub, nameOf(), (text) => {
      const read = (session: string) => {
        others.leave();
        return follow(line.value, session);
      };
      ask?.(text, read).catch(tell);
    })
      .then((opened) => {
        if (isClosed) void opened.close();
        return (line.value = opened);
      })
      .finally(() => (opening = null)));

  async function ready(): Promise<VoiceLine> {
    // Its parts are gone if the connection was away for long, or if the Audio app has been removed.
    if (line.value && !objects.value.has(line.value.ear.id)) {
      void line.value.close();
      line.value = null;
    }
    return line.value ?? (await open());
  }
  /** Somebody has pressed something, which browsers want before they play audio. */
  async function attempt(action: (line: VoiceLine) => Promise<unknown>): Promise<void> {
    if (!isThere.value) return;
    problem.value = "";
    others.leave();
    try {
      const opened = await ready();
      void opened.station.allowAudio();
      opened.hush();
      await action(opened);
    } catch (error) {
      tell(error); // The message is still sent, and the answer can be read.
    }
  }

  return {
    line,
    problem: computed(() => problem.value || line.value?.station.state.problem || line.value?.state.problem || ""),
    /** The Audio app runs, and this browser may use it. */
    isThere,
    /** Something is read aloud, here or in another page or app of this browser. */
    isSpeaking: computed(() => isSpeaking.value || others.isSpeaking.value),

    /** `interrupt` stops what the agent is writing, so that it is ready for what is said now. */
    async press(how: Ask, interrupt?: () => void): Promise<void> {
      ask = how;
      interrupt?.();
      others.leave();
      isHeld = true;
      problem.value = "";
      try {
        const opened = await ready();
        if (isHeld) opened.press();
      } catch (error) {
        tell(error);
      }
    },
    release(): void {
      isHeld = false;
      line.value?.release();
    },
    /** What is being read aloud in this browser stops, and the rest of the answer is only written. */
    hush(): void {
      hush();
      others.hush();
    },
    /** The answers in this session are read aloud, also to a message that was written. */
    read: (session: string) => attempt((line) => follow(line, session)),
    /** Reads one text, and not what comes after it. */
    say: (text: string) =>
      attempt(async (line) => {
        await follow(line, null);
        await line.say(text);
      }),
    /** The answer is only written. With a session, no other page reads its answers either. */
    leave(session?: string): void {
      leave();
      if (session) others.leaveSession(session);
    },
    async close(): Promise<void> {
      isClosed = true;
      stopFollowing?.();
      scope.stop();
      window.removeEventListener("pagehide", onPageHide);
      others.close();
      await line.value?.close();
      line.value = null;
    },
  };
}
