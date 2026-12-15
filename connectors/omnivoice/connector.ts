// Text to speech with OmniVoice, on the graphics card (DESIGN 14.13).

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Hub } from "@mixion/sdk";
import { serveModel, type SpeechModel } from "@mixion/speech";
import { type Card, readCard, reasonAgainst } from "./card";
import { findPlace, install, MODEL, NEEDS, type Place } from "./install";

export interface Options {
  /** One that has OmniVoice already. Empty to use our own. */
  python: string;
  /** In GB. */
  freeMemory: number;
  data: string;
  log?: (text: string) => void;
  /** What tests use instead. */
  card?: () => Promise<Card | null>;
  extra?: string[];
}

export async function startConnector(hub: Hub, { python, freeMemory, data, log, card = readCard, extra = [] }: Options): Promise<SpeechModel> {
  const own = join(data, "python");
  mkdirSync(data, { recursive: true });
  // With a Python of somebody else, the model is found or fetched by OmniVoice itself.
  let place: Place | null = python ? { python, model: MODEL } : await findPlace(own);
  return serveModel(hub, {
    type: "TextToSpeechModel@1",
    key: "omnivoice",
    name: "OmniVoice",
    runsOn: "graphics",
    priority: 60,
    command: () => [place!.python, join(import.meta.dir, "worker.py"), place!.model, data, ...extra],
    env: {
      PYTHONIOENCODING: "utf-8",
      PYTHONWARNINGS: "ignore",
      TQDM_DISABLE: "1",
      HF_HUB_DISABLE_TELEMETRY: "1",
      // It would otherwise fetch programs from the internet and run them.
      USE_HUB_KERNELS: "0",
      ...(!python && { HF_HUB_OFFLINE: "1" }),
    },
    data,
    settings: {
      steps: { type: "integer", min: 4, max: 64, default: 12, label: "Steps", description: "More can sound better, and take longer. 8 takes about 0.4 seconds on a fast card, and 16 about 0.7" },
      speed: { type: "number", min: 0.5, max: 2, step: 0.05, default: 1, label: "Speed" },
      guidance: { type: "number", min: 0, max: 5, step: 0.1, default: 2, label: "Guidance", description: "How closely it follows the sample and the text" },
    },
    install: {
      needs: NEEDS,
      isThere: () => place !== null && existsSync(place.python),
      async run(tell, signal) {
        if (python) throw new Error(`${python} was not found. Change it in Administration`);
        await install(own, tell, signal);
        place = await findPlace(own);
      },
    },
    whyNot: async () => reasonAgainst(await card(), freeMemory),
    ...(log && { log }),
  });
}
