// Talking with an agent in Chat: what is said is sent as a message, and the answer is read aloud
// (DESIGN 14.11). There is one microphone and one voice for the whole page.

import type { Hub } from "@mixion/sdk";
import { useHub } from "@mixion/sdk/vue";
import { useLists } from "@mixion/ui/lists";
import { VoiceLine } from "@mixion/ui/voice-line";
import { computed, ref, shallowRef } from "vue";

/** Sends what was said. It calls `read` with the conversation before the answer can begin. */
export type Ask = (text: string, read: (session: string) => Promise<void>) => Promise<unknown>;

const line = shallowRef<VoiceLine | null>(null);
const problem = ref("");
let opening: Promise<VoiceLine> | null = null;
let isHeld = false;
/** From where the button was pressed last, since another conversation may be shown when the text is ready. */
let ask: Ask | null = null;

const tell = (error: unknown) => void (problem.value = (error as Error).message);

function open(hub: Hub): Promise<VoiceLine> {
  return (opening ??= VoiceLine.open(hub, "Chat", (text) => {
    const read = async (session: string) => line.value?.read(`${session}#outs.writing`);
    ask?.(text, read).catch(tell);
  })
    .then((opened) => (line.value = opened))
    .finally(() => (opening = null)));
}

export function useVoice() {
  const hub = useHub();
  const { objects, offers } = useLists();

  return {
    line,
    problem: computed(
      () => problem.value || line.value?.station.state.problem || line.value?.state.problem || "",
    ),
    /** The Audio app runs, and this browser may use it. */
    isThere: computed(() => [...offers.value.values()].some(({ type }) => type === "SpeechToText@1")),

    /** `interrupt` stops what the agent is writing, so that it is ready for what is said now. */
    async press(how: Ask, interrupt?: () => void): Promise<void> {
      ask = how;
      interrupt?.();
      isHeld = true;
      problem.value = "";
      try {
        // Its parts are gone if the connection was away for long, or if the Audio app has been removed.
        if (line.value && !objects.value.has(line.value.ear.id)) {
          void line.value.close();
          line.value = null;
        }
        const opened = line.value ?? (await open(hub));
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
    /** A question that was written gets an answer that is only written. */
    leave(): void {
      line.value?.hush();
      line.value?.read(null).catch(tell);
    },
  };
}
