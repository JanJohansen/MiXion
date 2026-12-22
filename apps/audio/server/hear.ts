// The node "Speech to text" (DESIGN 14.11).

import type { AudioFrame } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import type { ModelList } from "@mixion/speech";
import { leaveWithParent } from "./parent";

/** Shorter than this, somebody only touched the button, such as to interrupt. */
const SHORTEST = 0.3;
const LONGEST = 120;
/** If the audio stops without an end, the connection is gone. */
const QUIET_MS = 2000;
/** Of 32,768. A microphone that works has more noise than this. */
const SILENT = 60;

type Node = OwnedObject<DefinitionOf<"SpeechToText@1">>;

export async function offerHear(hub: Hub, models: ModelList): Promise<void> {
  await hub.offer("SpeechToText@1", { label: "Speech to text", category: "Voice", persist: true }, (node) => {
    const listener = new Listener(node as Node, models);
    const stop = leaveWithParent(hub, node as Node);
    return () => {
      stop();
      listener.close();
    };
  });
}

class Listener {
  #parts: AudioFrame[] = [];
  #seconds = 0;
  #isListening = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #last: Promise<void> = Promise.resolve();
  #working = 0;
  readonly #closing = new AbortController();
  readonly #stop: () => void;

  constructor(
    readonly node: Node,
    readonly models: ModelList,
  ) {
    this.#stop = node.ins.audio.listen(
      (frame, { start, end }) => {
        if (start) this.#begin();
        if (!this.#isListening) return; // It is the rest of something that was too long, or began before us.
        this.#add(frame);
        if (end) this.#end();
      },
      { onClose: () => this.#end() },
    );
  }

  close(): void {
    this.#closing.abort();
    clearTimeout(this.#timer);
    this.#stop();
  }

  #begin(): void {
    this.#end();
    this.#parts = [];
    this.#seconds = 0;
    this.#isListening = true;
    this.node.outs.error.set("");
    this.#show();
    this.node.events.speechStarted.emit();
    // It can start while somebody speaks.
    this.models.use(this.node.ins.model.value).catch(() => {});
  }

  #add(frame: AudioFrame): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#end(), QUIET_MS);
    const [first] = this.#parts;
    if (first && (first.sampleRate !== frame.sampleRate || first.channels !== frame.channels)) return;
    this.#parts.push(frame);
    this.#seconds += frame.samples.length / frame.channels / frame.sampleRate;
    if (this.#seconds >= LONGEST) this.#end();
  }

  #end(): void {
    if (!this.#isListening) return;
    clearTimeout(this.#timer);
    this.#isListening = false;
    const speech = join(this.#parts);
    this.#parts = [];
    const ended = performance.now();
    if (speech && this.#seconds >= SHORTEST) {
      this.#working++;
      this.#last = this.#last.then(() => this.#write(speech, ended)).finally(() => {
        this.#working--;
        this.#show();
      });
    }
    this.#show();
  }

  #show(): void {
    this.node.outs.status.set(this.#isListening ? "listening" : this.#working > 0 ? "working" : "idle");
  }

  async #write(speech: AudioFrame, ended: number): Promise<void> {
    const { outs, events, ins } = this.node;
    try {
      if (isSilent(speech)) throw new Error("The microphone gives no audio. It may be turned off");
      const model = await this.models.use(ins.model.value);
      const text = await model.hear(speech, this.#closing.signal);
      if (this.#closing.signal.aborted) return;
      outs.usedModel.set(model.name);
      if (!/[\p{L}\p{N}]/u.test(text)) throw new Error("No words were heard");
      outs.delay.set(Math.round(performance.now() - ended) / 1000);
      outs.text.set(text);
      events.transcribed.emit({ text });
    } catch (error) {
      if (!this.#closing.signal.aborted) outs.error.set((error as Error).message);
    }
  }
}

function join(parts: AudioFrame[]): AudioFrame | null {
  const [first] = parts;
  if (!first) return null;
  const samples = new Int16Array(parts.reduce((sum, part) => sum + part.samples.length, 0));
  let at = 0;
  for (const part of parts) {
    samples.set(part.samples, at);
    at += part.samples.length;
  }
  return { sampleRate: first.sampleRate, channels: first.channels, samples };
}

const isSilent = ({ samples }: AudioFrame) => samples.every((sample) => Math.abs(sample) < SILENT);
