// Speech to text with Parakeet, text to speech with Pocket, and removing noise with DPDFNet, all on
// the processor (DESIGN 14.12).

import { join } from "node:path";
import type { Hub } from "@mixion/sdk";
import { type ModelOptions, serveModel } from "@mixion/speech";
import { download, type Files, isComplete, sizeOf } from "@mixion/speech/download";
import { DPDFNET, PARAKEET, POCKET } from "./models";

export interface Options {
  /** For the models. */
  folder: string;
  /** For samples of voices. */
  data: string;
  threads: number;
  log?: (text: string) => void;
}

export async function startConnector(hub: Hub, { folder, data, threads, log }: Options): Promise<{ stop(): Promise<void> }> {
  const common = (files: Files, program: string): Pick<ModelOptions, "runsOn" | "command" | "install"> => ({
    runsOn: "processor",
    command: () => [process.execPath, join(import.meta.dir, program), join(folder, files.folder), String(threads)],
    install: {
      needs: `${sizeOf(files)} from huggingface.co`,
      isThere: () => isComplete(folder, files),
      run: (tell, signal) => download(folder, files, tell, signal),
    },
  });
  const models = await Promise.all([
    serveModel(hub, {
      ...common(PARAKEET, "hear.ts"),
      type: "SpeechToTextModel@1",
      key: "parakeet",
      name: "Parakeet",
      priority: 50,
      data: join(data, "parakeet"),
      ...(log && { log }),
    }),
    serveModel(hub, {
      ...common(POCKET, "speak.ts"),
      type: "TextToSpeechModel@1",
      key: "pocket",
      name: "Pocket",
      priority: 40,
      data: join(data, "pocket"),
      settings: {
        steps: {
          type: "integer",
          min: 1,
          max: 10,
          default: 2,
          label: "Steps",
          description: "More can sound better, and takes a little longer",
        },
      },
      ...(log && { log }),
    }),
    serveModel(hub, {
      ...common(DPDFNET, "clean.ts"),
      type: "NoiseSuppressionModel@1",
      key: "dpdfnet",
      name: "DPDFNet",
      priority: 50,
      data: join(data, "dpdfnet"),
      ...(log && { log }),
    }),
  ]);
  return { stop: async () => void (await Promise.all(models.map((model) => model.stop()))) };
}
