// What the pages of the Audio app share.

import type { AudioFrame } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { audioVolume } from "@mixion/ui/frame";
import { useLists } from "@mixion/ui/lists";
import { Speaker } from "@mixion/ui/audio";
import { computed } from "vue";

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
    noiseSuppressors: ofType("NoiseSuppressionModel@1"),
  };
}

/** The address of a page here, such as #voice/plugin-audio/voice.ann */
export const addressOf = (view: string, id = "") => `#${view}${id && `/${id}`}`;

const speaker = new Speaker(
  () => {},
  () => {},
);
/** Plays a sample, instead of one that is being played. */
export async function listenTo(audio: AudioFrame): Promise<void> {
  speaker.silence();
  speaker.setVolume(audioVolume.value);
  await speaker.allow(audio.sampleRate);
  speaker.play(audio);
}
