// What the Audio app does without a browser: the voices, and the nodes for speech.

import type { Hub } from "@mixion/sdk";
import { ModelList } from "@mixion/speech";
import { offerHear } from "./hear";
import { offerSpeak } from "./speak";
import { Voices } from "./voices";

export async function startServer(hub: Hub, data: string): Promise<{ stop(): void }> {
  const writers = new ModelList(hub, "SpeechToTextModel@1");
  const speakers = new ModelList(hub, "TextToSpeechModel@1");
  const noiseSuppressors = new ModelList(hub, "NoiseSuppressionModel@1");
  const voices = new Voices(hub, data, noiseSuppressors);

  // Models work out what they need about each voice before it is used. They keep it themselves.
  let learning = Promise.resolve();
  const learn = (model: string, choices: ReturnType<Voices["choose"]>[]) => {
    learning = learning.then(async () => {
      for (const voice of choices) {
        try {
          if (voice) await (await speakers.get(model))?.learn(voice);
        } catch (error) {
          hub.onWarning(`A voice could not be prepared: ${(error as Error).message}`);
        }
      }
    });
  };
  voices.onChange((voice) => speakers.readyIds.forEach((model) => learn(model, [voice])));
  speakers.onReady((model) => learn(model, voices.all));

  await voices.start();
  await offerHear(hub, writers);
  await offerSpeak(hub, speakers, voices);
  return {
    stop() {
      writers.stop();
      speakers.stop();
      noiseSuppressors.stop();
    },
  };
}
