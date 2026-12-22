// The node "Text to speech" (DESIGN 14.11).

import type { AudioFrame } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import type { ModelList, ReadyModel } from "@mixion/speech";
import { leaveWithParent } from "./parent";
import { Sentences, together } from "./sentences";
import type { Divide, Voices } from "./voices";

/** Audio is sent so long before it is to be heard. What has been sent can still be heard after `stop`. */
const AHEAD_MS = 400;
const FRAME_MS = 40;
/** It makes no more than this before it has been heard, in case somebody interrupts. */
const MOST_READY_MS = 20_000;
const PAUSE_MS = 120;
/** If nothing more comes, what there is of a sentence is read. */
const QUIET_MS = 3000;
/** In one go, when sentences are said together. With more than 30 seconds of audio, OmniVoice would divide it by itself. */
const MOST_LETTERS = 400;
/** With `first`, the rest is made when only this much can still be heard, even if more is being written. */
const SOON_MS = 1500;

type Node = OwnedObject<DefinitionOf<"TextToSpeech@1">>;

/** One text, which may still be being written. */
interface Text {
  /** What has not been said yet. */
  parts: string[];
  isComplete: boolean;
  /** Nothing has been added for a while, so it may be over. */
  isQuiet: boolean;
  begun: number;
}

export async function offerSpeak(hub: Hub, models: ModelList, voices: Voices): Promise<void> {
  await hub.offer("TextToSpeech@1", { label: "Text to speech", category: "Voice", persist: true }, (node) => {
    const speaker = new Speaker(node as Node, models, voices);
    const stop = leaveWithParent(hub, node as Node);
    return () => {
      stop();
      speaker.close();
    };
  });
}

class Speaker {
  readonly #texts: Text[] = [];
  readonly #sentences = new Sentences();
  #control = new AbortController();
  #isWorking = false;
  /** After `stop`, the rest of the text that was being written is not wanted. */
  #isIgnoring = false;
  #stopListening = () => {};
  #quietTimer: ReturnType<typeof setTimeout> | undefined;
  /** Something has been added, or somebody has stopped it. */
  #wake = () => {};

  constructor(
    readonly node: Node,
    readonly models: ModelList,
    readonly voices: Voices,
  ) {
    const { ins, outs, calls } = node;
    outs.audio.onDemand(({ active }) => {
      this.#stopListening();
      this.#stopListening = () => {};
      if (!active) return this.stop();
      this.#isIgnoring = false;
      this.#stopListening = ins.text.listen(
        (text, { start, end }) => {
          if (start) this.#begin();
          if (this.#isIgnoring) return;
          this.#add(text);
          if (end) this.#complete();
        },
        {
          // It is linked to another text.
          onOpen: () => (this.#isIgnoring = false),
          onClose: () => this.#complete(),
        },
      );
    });
    calls.say.handle(({ text }) => {
      if (!outs.audio.isActive) throw new Error("Nobody receives the audio. Link it to a speaker");
      this.#begin();
      this.#add(text);
      this.#complete();
    });
    calls.stop.handle(() => this.stop());
  }

  close(): void {
    this.#stopListening();
    this.stop();
  }

  stop(): void {
    this.#isIgnoring = true;
    clearTimeout(this.#quietTimer);
    this.#sentences.end();
    this.#texts.length = 0;
    this.#control.abort();
    this.#control = new AbortController();
    this.#wake();
  }

  #begin(): void {
    this.#complete();
    this.#isIgnoring = false;
  }

  #add(text: string): void {
    if (!text) return;
    let last = this.#texts.at(-1);
    if (!last || last.isComplete) {
      last = { parts: [], isComplete: false, isQuiet: false, begun: performance.now() };
      this.#texts.push(last);
      void this.#work();
    }
    last.isQuiet = false;
    last.parts.push(...this.#sentences.add(text));
    this.#wake();
    clearTimeout(this.#quietTimer);
    this.#quietTimer = setTimeout(() => {
      last.parts.push(...this.#sentences.end());
      last.isQuiet = true;
      this.#wake();
    }, QUIET_MS);
  }

  #complete(): void {
    clearTimeout(this.#quietTimer);
    const last = this.#texts.at(-1);
    if (!last || last.isComplete) return;
    last.parts.push(...this.#sentences.end());
    last.isComplete = true;
    this.#wake();
  }

  async #work(): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs, events } = this.node;
    while (this.#texts.length > 0) {
      const text = this.#texts[0]!;
      const { signal } = this.#control;
      outs.status.set("working");
      outs.error.set("");
      try {
        await this.#read(text, signal);
      } catch (error) {
        if (!signal.aborted) outs.error.set((error as Error).message);
      }
      // `stop` has emptied the list, and something new may be in it.
      if (this.#texts[0] === text) this.#texts.shift();
    }
    outs.status.set("idle");
    events.finished.emit();
    this.#isWorking = false;
  }

  /** What is said in one go now. It waits until that has been written. Null when there is no more. */
  async #next(text: Text, isFirst: boolean, player: Player, signal: AbortSignal): Promise<string | null> {
    const wanted = this.node.ins.divide.value ?? "usual";
    const divide: Divide = wanted === "usual" ? this.voices.divide : wanted;
    const { parts } = text;
    while (!signal.aborted) {
      let soon: ReturnType<typeof setTimeout> | undefined;
      const woken = new Promise<void>((resolve) => {
        this.#wake = resolve;
        if (divide === "first" && parts.length > 0) soon = setTimeout(resolve, Math.max(0, player.leftMs - SOON_MS) + 10);
      });
      if (parts.length > 0) {
        if (divide === "sentences" || (divide === "first" && isFirst)) {
          clearTimeout(soon);
          return parts.shift()!;
        }
        const isEnough = text.isComplete || text.isQuiet || parts.join(" ").length >= MOST_LETTERS;
        if (isEnough || (divide === "first" && player.leftMs <= SOON_MS)) {
          clearTimeout(soon);
          return together(parts, MOST_LETTERS);
        }
      } else if (text.isComplete) return null;
      await woken;
      clearTimeout(soon);
    }
    return null;
  }

  /** Makes the speech and sends it at the same time, since making it is faster. */
  async #read(text: Text, signal: AbortSignal): Promise<void> {
    const player = new Player(this.node, signal, () => {
      this.node.outs.status.set("speaking");
      this.node.outs.delay.set(Math.round(performance.now() - text.begun) / 1000);
    });
    const failed = new Set<string>();
    // It starts while the first sentence is being written.
    let model: ReadyModel | null = await this.models.use(this.node.ins.model.value);
    let problem = "";
    try {
      for (let isFirst = true; ; isFirst = false) {
        const part = await this.#next(text, isFirst, player, signal);
        if (part === null) break;
        const voice = this.voices.choose(this.node.ins.voice.value);
        while (model && !signal.aborted) {
          let hasAudio = false;
          try {
            for await (const frame of model.speak(part, voice, signal)) {
              hasAudio = true;
              this.node.outs.usedModel.set(model.name);
              await player.add(frame);
            }
            break;
          } catch (error) {
            if (signal.aborted) break;
            problem = (error as Error).message;
            failed.add(model.id);
            // Another one says the same sentence, but not if a part of it has been heard.
            model = await this.models.use(this.node.ins.model.value, { except: failed }).catch(() => null);
            if (hasAudio) break;
          }
        }
        if (!model) break;
        player.pause(PAUSE_MS);
      }
    } finally {
      await player.end();
    }
    if (problem) throw new Error(problem);
  }
}

/** Sends audio a little before it is to be heard, so that it can be stopped at any time. */
class Player {
  readonly #ready: AudioFrame[] = [];
  #readyMs = 0;
  #isComplete = false;
  #hasBegun = false;
  #format: Pick<AudioFrame, "sampleRate" | "channels"> = { sampleRate: 24_000, channels: 1 };
  /** When what is sent next is to be heard. */
  #at = 0;
  #wake = () => {};
  readonly #sending: Promise<void>;

  constructor(
    readonly node: Node,
    readonly signal: AbortSignal,
    readonly onBegin: () => void,
  ) {
    signal.addEventListener("abort", () => this.#wake());
    this.#sending = this.#send();
  }

  /** How long there is still something to hear. */
  get leftMs(): number {
    return this.#readyMs + Math.max(0, this.#at - performance.now());
  }

  /** Waits if there is much already. */
  async add(frame: AudioFrame): Promise<void> {
    if (frame.samples.length === 0) return;
    const { sampleRate, channels, samples } = frame;
    this.#format = { sampleRate, channels };
    const size = Math.round((sampleRate * FRAME_MS) / 1000) * channels;
    for (let at = 0; at < samples.length; at += size) {
      const part = samples.subarray(at, at + size);
      this.#ready.push({ sampleRate, channels, samples: part });
      this.#readyMs += (part.length / channels / sampleRate) * 1000;
    }
    this.#wake();
    while (this.#readyMs > MOST_READY_MS && !this.signal.aborted) await Bun.sleep(100);
  }

  pause(ms: number): void {
    if (!this.#hasBegun && this.#ready.length === 0) return;
    const { sampleRate, channels } = this.#format;
    this.#ready.push({ sampleRate, channels, samples: new Int16Array(Math.round((sampleRate * ms) / 1000) * channels) });
    this.#readyMs += ms;
  }

  /** Resolves when all of it has been heard. */
  async end(): Promise<void> {
    this.#isComplete = true;
    this.#wake();
    await this.#sending;
  }

  async #send(): Promise<void> {
    const { audio } = this.node.outs;
    while (!this.signal.aborted) {
      const next = this.#ready.shift();
      if (!next) {
        if (this.#isComplete) break;
        await new Promise<void>((resolve) => (this.#wake = resolve));
        continue;
      }
      const ms = (next.samples.length / next.channels / next.sampleRate) * 1000;
      this.#readyMs -= ms;
      this.#at = Math.max(this.#at, performance.now());
      const early = this.#at - performance.now() - AHEAD_MS;
      if (early > 0) await Bun.sleep(early);
      if (this.signal.aborted) break;
      const isFirst = !this.#hasBegun;
      this.#hasBegun = true;
      audio.write(next, { start: isFirst });
      if (isFirst) this.onBegin();
      this.#at += ms;
    }
    if (!this.#hasBegun) return;
    audio.write({ ...this.#format, samples: new Int16Array() }, { end: true });
    if (!this.signal.aborted) await Bun.sleep(Math.max(0, this.#at - performance.now()));
  }
}
