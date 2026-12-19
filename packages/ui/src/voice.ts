// One microphone and one voice for a page, which are made when they are first used. What is said is
// sent to a conversation, and the answers are read aloud (DESIGN 14.11).

import type { Hub } from "@mixion/sdk";
import { computed, ref, shallowRef } from "vue";
import type { Lists } from "./lists";
import { VoiceLine } from "./voice-line";

/** Sends what was said. It calls `read` with the conversation before the answer can begin. */
export type Ask = (text: string, read: (session: string) => Promise<void>) => Promise<unknown>;

export type Voice = ReturnType<typeof createVoice>;

export function createVoice(hub: Hub, { objects, offers }: Pick<Lists, "objects" | "offers">, nameOf: () => string) {
  const line = shallowRef<VoiceLine | null>(null);
  const problem = ref("");
  let opening: Promise<VoiceLine> | null = null;
  let isHeld = false;
  let isClosed = false;
  /** From where the button was pressed last, since another conversation may be shown when the text is ready. */
  let ask: Ask | null = null;

  const tell = (error: unknown) => void (problem.value = (error as Error).message);
  const isThere = computed(() => [...offers.value.values()].some(({ type }) => type === "SpeechToText@1"));

  const open = (): Promise<VoiceLine> =>
    (opening ??= VoiceLine.open(hub, nameOf(), (text) => {
      const read = async (session: string) => line.value?.read(`${session}#outs.writing`);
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
  /** Somebody has pressed something, which browsers want before they make a sound. */
  async function attempt(action: (line: VoiceLine) => Promise<unknown>): Promise<void> {
    if (!isThere.value) return;
    problem.value = "";
    try {
      const opened = await ready();
      void opened.station.allowSound();
      opened.hush();
      await action(opened);
    } catch (error) {
      tell(error); // The question is still asked, and the answer can be read.
    }
  }

  return {
    line,
    problem: computed(() => problem.value || line.value?.station.state.problem || line.value?.state.problem || ""),
    /** The Audio app runs, and this browser may use it. */
    isThere,

    /** `interrupt` stops what the agent is writing, so that it is ready for what is said now. */
    async press(how: Ask, interrupt?: () => void): Promise<void> {
      ask = how;
      interrupt?.();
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
    /** What is being read aloud stops, and the rest of the answer is only written. */
    hush(): void {
      line.value?.hush();
    },
    /** The answers in this conversation are read aloud, also to a question that was written. */
    read: (session: string) => attempt((line) => line.read(`${session}#outs.writing`)),
    /** Reads one text, and not what comes after it. */
    say: (text: string) =>
      attempt(async (line) => {
        await line.read(null);
        await line.say(text);
      }),
    /** The answer is only written. */
    leave(): void {
      line.value?.hush();
      line.value?.read(null).catch(tell);
    },
    async close(): Promise<void> {
      isClosed = true;
      await line.value?.close();
      line.value = null;
    },
  };
}
