// What the pages of the Audio app share.

import type { DefinitionOf, Hub, RemoteObject } from "@mixion/sdk";
import { browserName } from "@mixion/ui/connect";
import { useLists } from "@mixion/ui/lists";
import { shareStation, type Station } from "@mixion/ui/station";
import { computed, ref, shallowRef } from "vue";

export function useAudio() {
  const { objects, links, isA } = useLists();
  const ofType = <T extends string>(type: T) =>
    computed(() =>
      [...objects.value.values()]
        .filter(({ descriptor }) => isA(descriptor.type, type))
        .map(({ object, descriptor }) => ({ id: descriptor.id, descriptor, object: object as unknown as RemoteObject<DefinitionOf<T>> }))
        .sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name)),
    );
  const makers = ofType("Voices@1");
  return {
    objects,
    links,
    voices: ofType("Voice@1"),
    maker: computed(() => makers.value[0]?.object),
    writers: ofType("SpeechToTextModel@1"),
    speakers: ofType("TextToSpeechModel@1"),
    cleaners: ofType("SoundCleaner@1"),
  };
}

/** The address of a page here, such as #voice/plugin-audio/voice.ann */
export const addressOf = (view: string, id = "") => `#${view}${id && `/${id}`}`;

// --- This browser as an object, for as long as the app is open ---

const NAME = "mixion-audio-name";
const VOLUME = "mixion-audio-volume";
export const station = shallowRef<Station | null>(null);
export const stationName = ref(localStorage.getItem(NAME) ?? "");
export const stationProblem = ref("");

/** After a reload, the page before may still be known for a moment. */
const TRIES = 8;

export async function startStation(hub: Hub): Promise<void> {
  stationName.value ||= browserName();
  for (let left = TRIES; ; left--) {
    try {
      const volume = Number(localStorage.getItem(VOLUME) ?? 100);
      const shared = await shareStation(hub, { key: "station", name: stationName.value, ins: { volume } });
      shared.object.ins.volume.onChange((volume) => localStorage.setItem(VOLUME, String(volume ?? 100)));
      station.value = shared;
      stationProblem.value = "";
      return;
    } catch (error) {
      const { code, message } = error as Error & { code?: string };
      if (code === "object_exists" && left > 0) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      stationProblem.value =
        code === "object_exists"
          ? "Audio is open in another tab or window of this browser, which has the microphone and the speaker."
          : message;
      return;
    }
  }
}

export async function renameStation(name: string): Promise<void> {
  stationName.value = name;
  localStorage.setItem(NAME, name);
  await station.value?.object.rename({ name });
}
