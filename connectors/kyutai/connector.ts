// Text to speech with Kyutai's own program for Pocket, on the processor (DESIGN 14.14).

import { join } from "node:path";
import type { Hub } from "@mixion/sdk";
import { serveModel } from "@mixion/speech";
import { programFor, VARIANTS } from "./files";
import { findPlace, install, needsOf, type Place } from "./install";

export interface Options {
  /** From Hugging Face, of somebody who has accepted the terms. Empty without one. */
  token: string;
  data: string;
  log?: (text: string) => void;
  /** What tests use instead of the program and the models. */
  place?: Place;
}

export async function startConnector(hub: Hub, { token, data, log, place }: Options): Promise<{ stop(): Promise<void> }> {
  const program = programFor();
  const models = await Promise.all(
    VARIANTS.map((variant) => {
      const { key, name, priority } = variant;
      // Each has all that it needs, so both can be installed at the same time.
      const root = join(data, key);
      const find = () => place ?? findPlace(root, variant, program, token);
      return serveModel(hub, {
        type: "TextToSpeechModel@1",
        key: `pocket-${key}`,
        name,
        runsOn: "processor",
        priority,
        command: () => [process.execPath, join(import.meta.dir, "speak.ts"), JSON.stringify(find())],
        // It has all files. This also keeps it from using a login of whoever runs MiXion.
        env: { HF_HUB_OFFLINE: "1", HF_HOME: join(root, "unused") },
        data: root,
        install: {
          needs: needsOf(variant, token),
          isThere: () => find() !== null,
          run: (tell, signal) => install(root, variant, program, token, tell, signal),
        },
        ...(log && { log }),
      });
    }),
  );
  return { stop: async () => void (await Promise.all(models.map((model) => model.stop()))) };
}
