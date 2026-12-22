// Finds the models that others share, and chooses the best one that works (DESIGN 14.11).

import type { Json, AudioFrame } from "@mixion/core";
import type { DefinitionOf, Discovery, Hub, RemoteObject } from "@mixion/sdk";
import { readWav, writeWav } from "./wav";

type Kind = "SpeechToTextModel@1" | "TextToSpeechModel@1" | "NoiseSuppressionModel@1";
const DOES: Record<Kind, string> = {
  "SpeechToTextModel@1": "turn speech into text",
  "TextToSpeechModel@1": "turn text into speech",
  "NoiseSuppressionModel@1": "remove noise",
};
type Remote = RemoteObject<DefinitionOf<"TextToSpeechModel@1">>;

export interface VoiceChoice {
  /** Made with `sampleId`. */
  id: string;
  text: string;
  wav: () => Promise<Uint8Array> | Uint8Array;
  /** For each model, by the id of its object. */
  settings: Record<string, Record<string, Json>>;
}

interface Known {
  object: Remote;
  priority: number;
  mode: string;
  status: string;
  error: string;
  stops: (() => void)[];
  preparing: Promise<ReadyModel> | null;
}

/** A large model can take long to load, and is then used from the next time. */
const LONGEST_MS = 5 * 60_000;
const FIRST_MS = 1000;

export class ModelList {
  readonly #known = new Map<string, Known>();
  readonly #found: Discovery<DefinitionOf<"TextToSpeechModel@1">>;
  readonly #listeners = new Set<(id: string) => void>();

  constructor(
    readonly hub: Hub,
    readonly kind: Kind,
  ) {
    this.#found = hub.discover(kind) as unknown as Discovery<DefinitionOf<"TextToSpeechModel@1">>;
    this.#found.on("added", (object) => {
      const known: Known = { object, priority: 0, mode: "auto", status: "", error: "", stops: [], preparing: null };
      this.#known.set(object.id, known);
      known.stops.push(
        object.ins.priority.subscribe((priority) => (known.priority = priority ?? 0)),
        object.ins.mode.subscribe((mode) => (known.mode = mode ?? "auto")),
        object.outs.error.subscribe((error) => (known.error = error ?? "")),
        object.outs.status.subscribe((status, { stale }) => {
          const before = known.status;
          known.status = stale ? "" : (status ?? "");
          if (known.status === "ready" && before !== "ready") for (const tell of this.#listeners) tell(object.id);
        }),
      );
    });
    this.#found.on("removed", ({ id }) => {
      for (const stop of this.#known.get(id)?.stops ?? []) stop();
      this.#known.delete(id);
    });
  }

  /** Calls `listener` each time a model has become ready. */
  onReady(listener: (id: string) => void): void {
    this.#listeners.add(listener);
  }

  get readyIds(): string[] {
    return [...this.#known.values()].filter(({ status }) => status === "ready").map(({ object }) => object.id);
  }

  /**
   * The best model that is ready. Better ones are started meanwhile, for the next time. If none is
   * ready, the first that becomes so. `except` are those that have just failed.
   */
  async use(wanted: string | null, { except = new Set<string>() }: { except?: ReadonlySet<string> } = {}): Promise<ReadyModel> {
    await this.#found.ready;
    // Their values come a moment after they have been found.
    for (const end = Date.now() + FIRST_MS; [...this.#known.values()].some(({ status, object }) => !status && object.online) && Date.now() < end; ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const all = [...this.#known.values()].filter(({ object, status }) => status && (!wanted || object.id === wanted));
    if (all.length === 0) {
      throw new Error(wanted ? "The chosen model is not running" : `No model can ${DOES[this.kind]}. A plugin for it must be approved in Administration`);
    }
    const usable = all
      .filter(({ mode, status, object }) => mode !== "off" && !["missing", "installing"].includes(status) && !except.has(object.id))
      .sort((a, b) => b.priority - a.priority || a.object.id.localeCompare(b.object.id));
    if (usable.length === 0) {
      const failed = all.find(({ object }) => except.has(object.id));
      if (failed) throw new Error(failed.error || `${failed.object.name} failed`);
      const missing = all.find(({ status }) => ["missing", "installing"].includes(status));
      throw new Error(missing ? `${missing.object.name} must be installed first, in the app Audio` : "All models for it have been turned off");
    }
    const ready = usable.findIndex(({ status }) => status === "ready");
    const starting = (ready < 0 ? usable : usable.slice(0, ready)).map((known) => this.#prepare(known));
    if (ready >= 0) {
      for (const attempt of starting) attempt.catch(() => {});
      return this.#prepare(usable[ready]!);
    }
    try {
      return await Promise.any(starting);
    } catch (error) {
      // What is said about the best one.
      throw (error as AggregateError).errors[0];
    }
  }

  #prepare(known: Known): Promise<ReadyModel> {
    return (known.preparing ??= (async () => {
      const { object } = known;
      try {
        for (const end = Date.now() + LONGEST_MS; known.status !== "ready" || !(await object.outs.url.get()); ) {
          if ((await object.calls.prepare()).isReady) break;
          if (Date.now() > end) throw new Error("It takes too long to start");
        }
        const [url, { token }] = await Promise.all([object.outs.url.get(), object.calls.token()]);
        return new ReadyModel(object.id, object.descriptor.name, url!, token);
      } catch (error) {
        throw new Error(`${object.descriptor.name}: ${(error as Error).message}`);
      } finally {
        known.preparing = null;
      }
    })());
  }

  /** One that is ready already, such as to let it learn a voice. */
  get(id: string): Promise<ReadyModel> | null {
    const known = this.#known.get(id);
    return known?.status === "ready" ? this.#prepare(known) : null;
  }

  stop(): void {
    this.#found.stop();
    for (const { stops } of this.#known.values()) for (const stop of stops) stop();
  }
}

/** Answers requests now. */
export class ReadyModel {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly url: string,
    readonly token: string,
  ) {}

  async hear(speech: AudioFrame, signal?: AbortSignal): Promise<string> {
    const answer = await this.#ask("/hear", { body: writeWav(speech), ...(signal && { signal }) });
    return ((await answer.json()) as { text: string }).text;
  }

  /** The same audio with one channel, and without its noise. */
  async clean(audio: AudioFrame, signal?: AbortSignal): Promise<AudioFrame> {
    const answer = await this.#ask("/clean", { body: writeWav(audio), ...(signal && { signal }) });
    return readWav(await answer.bytes());
  }

  /** The speech in frames, as it is made. */
  async *speak(text: string, voice: VoiceChoice | null, signal?: AbortSignal): AsyncGenerator<AudioFrame, void> {
    const answer = await this.#askWithVoice("/speak", text, voice, signal);
    const sampleRate = Number(answer.headers.get("x-sample-rate"));
    // A chunk can end in the middle of a sample.
    let rest = new Uint8Array();
    for await (const chunk of answer.body as ReadableStream<Uint8Array>) {
      const bytes = new Uint8Array(rest.length + chunk.length);
      bytes.set(rest);
      bytes.set(chunk, rest.length);
      const whole = bytes.length - (bytes.length % 2);
      rest = bytes.slice(whole);
      if (whole > 0) yield { sampleRate, channels: 1, samples: new Int16Array(bytes.buffer, 0, whole / 2) };
    }
  }

  async learn(voice: VoiceChoice): Promise<void> {
    await this.#askWithVoice("/learn", "", voice);
  }

  async #askWithVoice(path: string, text: string, voice: VoiceChoice | null, signal?: AbortSignal): Promise<Response> {
    const about = voice && { id: voice.id, text: voice.text, settings: voice.settings[this.id] ?? {} };
    const request = { body: JSON.stringify({ text, voice: about }), ...(signal && { signal }) };
    const answer = await this.#ask(path, request, [409]);
    if (answer.status !== 409) return answer;
    await this.#ask(`/samples/${voice!.id}`, { method: "PUT", body: (await voice!.wav()) as Uint8Array<ArrayBuffer> });
    return this.#ask(path, request);
  }

  async #ask(path: string, request: RequestInit, alsoFine: number[] = []): Promise<Response> {
    const headers = { authorization: `Bearer ${this.token}` };
    const answer = await fetch(`${this.url}${path}`, { method: "POST", ...request, headers, redirect: "error" });
    if (answer.ok || alsoFine.includes(answer.status)) return answer;
    const { problem } = (await answer.json().catch(() => ({}))) as { problem?: string };
    throw new Error(`${this.name}: ${problem ?? `It answered with ${answer.status}`}`);
  }
}
