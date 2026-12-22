// Voices: each is a folder with a sample and what is said in it. An object shows it (DESIGN 14.11).

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Json, MixionError } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { type ModelList, mono, readWav, sampleId, secondsOf, type VoiceChoice, writeWav } from "@mixion/speech";

const SHORTEST = 2;
const LONGEST = 15;
/** In seconds. Longer ones are sent in parts, since the hub gives up on a call after 30 seconds. */
const LONGEST_TO_CLEAN = 10;
const LONGEST_TEXT = 1000;
const MOST = 100;

export type Divide = "sentences" | "first" | "all";
type Settings = Record<string, Record<string, Json>>;
interface Voice {
  name: string;
  text: string;
  settings: Settings;
}
interface Known {
  folder: string;
  voice: Voice;
  choice: VoiceChoice;
  object: OwnedObject<DefinitionOf<"Voice@1">>;
}

const invalid = (message: string) => new MixionError("invalid_value", message);

export class Voices {
  readonly #known = new Map<string, Known>();
  readonly #listeners = new Set<(choice: VoiceChoice) => void>();
  #maker: OwnedObject<DefinitionOf<"Voices@1">> | null = null;

  constructor(
    readonly hub: Hub,
    readonly data: string,
    readonly noiseSuppressors: ModelList,
  ) {}

  async start(): Promise<void> {
    const folder = join(this.data, "voices");
    mkdirSync(folder, { recursive: true });
    for (const key of readdirSync(folder)) {
      try {
        await this.#share(key, JSON.parse(readFileSync(join(folder, key, "voice.json"), "utf8")));
      } catch (error) {
        this.hub.onWarning(`The voice in ${join(folder, key)} cannot be used: ${(error as Error).message}`);
      }
    }
    this.#maker = await this.hub.share("Voices@1", { key: "voices", name: "Voices", persist: true });
    this.#maker.calls.create.handle(({ name, text, wav }) => this.#create(name, text, wav));
    this.#maker.calls.clean.handle(({ wav }) => this.#clean(wav));
  }

  /** Called for a voice that is new or has been changed. */
  onChange(listener: (choice: VoiceChoice) => void): void {
    this.#listeners.add(listener);
  }

  get all(): VoiceChoice[] {
    return [...this.#known.values()].map(({ choice }) => choice);
  }

  /** The voice that somebody has chosen, or the usual one. Null if the model should use its own. */
  choose(wanted: string | null): VoiceChoice | null {
    return this.#known.get(wanted || this.#maker?.ins.voice.value || "")?.choice ?? null;
  }

  /** What is said in one go, if the node has not chosen. */
  get divide(): Divide {
    return this.#maker?.ins.divide.value ?? "sentences";
  }

  async #clean(base64: string): Promise<{ wav: string; by: string }> {
    const sound = readBase64(base64);
    if (secondsOf(sound) > LONGEST_TO_CLEAN) throw invalid(`The recording is longer than ${LONGEST_TO_CLEAN} seconds`);
    const model = await this.noiseSuppressors.use(null);
    return { wav: Buffer.from(writeWav(await model.clean(sound))).toString("base64"), by: model.name };
  }

  async #create(name: string, text: string, base64: string): Promise<{ object: string }> {
    const title = checkName(name);
    const said = checkText(text);
    if (this.#known.size >= MOST) throw new MixionError("denied", `There are ${MOST} voices already`);
    const sample = mono(readBase64(base64));
    const seconds = secondsOf(sample);
    if (seconds < SHORTEST || seconds > LONGEST) {
      throw invalid(`The sample must have ${SHORTEST} to ${LONGEST} seconds, and this has ${seconds.toFixed(1)}`);
    }
    const letters = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
    const key = `${letters || "voice"}-${randomUUID().slice(0, 6)}`;
    const folder = join(this.data, "voices", key);
    const voice = { name: title, text: said, settings: {} };
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "sample.wav"), writeWav(sample));
    save(folder, voice);
    const { choice, object } = await this.#share(key, voice);
    this.#tell(choice);
    // The first one is probably what somebody wants to hear.
    const usual = this.#maker!.ins.voice;
    if (!this.#known.has(usual.value ?? "")) await usual.set(object.id);
    return { object: object.id };
  }

  async #share(key: string, { name, text, settings }: Voice): Promise<Known> {
    const folder = join(this.data, "voices", key);
    const path = join(folder, "sample.wav");
    const wav = readFileSync(path);
    const seconds = Math.round(secondsOf(readWav(wav)) * 10) / 10;
    const voice = { name, text, settings };
    const choiceOf = (): VoiceChoice => ({ id: sampleId(wav, voice.text), text: voice.text, settings: voice.settings, wav: () => readFileSync(path) });
    const about = () => ({ text: voice.text, seconds, sample: sampleId(wav, voice.text), settings: voice.settings });
    const object = await this.hub.share("Voice@1", { key: `voice.${key}`, name, outs: about() });
    const known: Known = { folder, voice, choice: choiceOf(), object };
    this.#known.set(object.id, known);

    object.calls.listen.handle(() => ({ wav: wav.toString("base64") }));
    object.calls.rename.handle(async ({ name }) => {
      voice.name = checkName(name);
      save(folder, voice);
      await object.rename({ name: voice.name });
    });
    object.calls.save.handle(({ text, settings }) => {
      voice.text = checkText(text);
      voice.settings = settings as Settings;
      save(folder, voice);
      known.choice = choiceOf();
      object.outs.text.set(voice.text);
      object.outs.sample.set(known.choice.id);
      object.outs.settings.set(voice.settings);
      this.#tell(known.choice);
    });
    object.calls.remove.handle(() => {
      const trash = join(this.data, "trash");
      mkdirSync(trash, { recursive: true });
      const target = join(trash, key);
      renameSync(folder, existsSync(target) ? `${target}-${randomUUID().slice(0, 6)}` : target);
      this.#known.delete(object.id);
      // The answer must be on its way first.
      setTimeout(() => void object.remove().catch((error: Error) => this.hub.onWarning(error.message)));
    });
    return known;
  }

  #tell(choice: VoiceChoice): void {
    for (const listener of this.#listeners) listener(choice);
  }
}

const readBase64 = (base64: string) => readWav(new Uint8Array(Buffer.from(base64, "base64")));
const save = (folder: string, voice: Voice) => writeFileSync(join(folder, "voice.json"), `${JSON.stringify(voice, null, 2)}\n`);

function checkName(name: string): string {
  const title = name.trim().slice(0, 60);
  if (!title) throw invalid("The voice needs a name");
  return title;
}
function checkText(text: string): string {
  const said = text.trim().replace(/\s+/g, " ");
  if (said.length > LONGEST_TEXT) throw invalid("The text is too long");
  return said;
}
