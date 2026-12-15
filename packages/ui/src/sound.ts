// The microphone and the speaker of this browser.

import type { Sound } from "@mixion/core";

const PIECE_SECONDS = 0.02;

/**
 * Runs beside the page, so a page that is busy makes no holes in the sound. It gives pieces of
 * 20 ms, with the samples of all channels in turn.
 */
const CAPTURE = `
registerProcessor("capture", class extends AudioWorkletProcessor {
  #piece = null; #at = 0;
  process([input]) {
    const channels = input.length;
    if (channels === 0) return true;
    const size = Math.round(sampleRate * ${PIECE_SECONDS}) * channels;
    for (let frame = 0; frame < input[0].length; frame++) {
      if (this.#piece?.length !== size) { this.#piece = new Int16Array(size); this.#at = 0; }
      for (let channel = 0; channel < channels; channel++) {
        this.#piece[this.#at++] = Math.max(-1, Math.min(1, input[channel][frame])) * 32767;
      }
      if (this.#at === size) {
        this.port.postMessage({ channels, samples: this.#piece }, [this.#piece.buffer]);
        this.#piece = null;
      }
    }
    return true;
  }
});`;

export interface Microphone {
  stop(): void;
}

/** The browser asks the person the first time, and shows that the microphone is on. */
export async function openMicrophone(onSound: (sound: Sound) => void, onLost: () => void): Promise<Microphone> {
  if (!navigator.mediaDevices) throw new Error("The browser allows the microphone only with https, or on localhost");
  let media: MediaStream;
  try {
    media = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    throw new Error(describe(error as DOMException));
  }
  const context = new AudioContext({ latencyHint: "interactive" });
  const stop = () => {
    for (const track of media.getTracks()) track.stop();
    if (context.state !== "closed") void context.close();
  };
  try {
    const address = URL.createObjectURL(new Blob([CAPTURE], { type: "text/javascript" }));
    await context.audioWorklet.addModule(address).finally(() => URL.revokeObjectURL(address));
    const capture = new AudioWorkletNode(context, "capture", { numberOfOutputs: 0 });
    const { sampleRate } = context;
    capture.port.onmessage = ({ data }) => onSound({ sampleRate, ...data });
    context.createMediaStreamSource(media).connect(capture);
    await context.resume();
  } catch (error) {
    stop();
    throw error;
  }
  media.getTracks()[0]!.onended = onLost;
  return { stop };
}

function describe({ name, message }: DOMException): string {
  if (name === "NotAllowedError") return "The microphone is not allowed for this page. Change it in the browser, beside the address";
  if (name === "NotFoundError") return "No microphone was found";
  return name === "NotReadableError" ? "The microphone is used by another program" : message;
}

/** So much is kept ready, so that a piece that is late makes no hole. */
const MARGIN = 0.08;

/** Plays pieces one after another. */
export class Speaker {
  #context: AudioContext | null = null;
  #volume: GainNode | null = null;
  #level = 1;
  /** When the next piece begins, in the time of the context. */
  #next = 0;
  readonly #playing = new Set<AudioBufferSourceNode>();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly onPlaying: (isPlaying: boolean) => void,
    readonly onProblem: (problem: string) => void,
  ) {}

  /** Browsers are silent until somebody has pressed something on the page. */
  async allow(sampleRate = 24_000): Promise<void> {
    await this.#contextFor(sampleRate).resume();
    this.onProblem("");
  }

  setVolume(percent: number): void {
    this.#level = percent / 100;
    if (this.#volume) this.#volume.gain.value = this.#level;
  }

  play({ sampleRate, channels, samples }: Sound): void {
    if (samples.length === 0) return;
    const context = this.#contextFor(sampleRate);
    if (context.state === "suspended") {
      this.onProblem("The browser allows no sound before somebody has pressed something here");
      void context.resume().then(() => this.onProblem(""));
      return;
    }
    const most = context.destination.maxChannelCount;
    const ready = channels > most ? stereoOf(samples, channels) : apart(samples, channels);
    if (context.destination.channelCount < ready.length) context.destination.channelCount = ready.length;
    const buffer = context.createBuffer(ready.length, ready[0]!.length, sampleRate);
    ready.forEach((data, channel) => buffer.copyToChannel(data, channel));
    const source = new AudioBufferSourceNode(context, { buffer });
    source.connect(this.#volume!);
    if (this.#next < context.currentTime) this.#next = context.currentTime + MARGIN;
    source.start(this.#next);
    this.#next += buffer.duration;
    this.#playing.add(source);
    source.onended = () => this.#playing.delete(source);
    this.onPlaying(true);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.onPlaying(false), (this.#next - context.currentTime) * 1000);
  }

  silence(): void {
    for (const source of this.#playing) source.stop();
    this.#playing.clear();
    this.#next = 0;
    clearTimeout(this.#timer);
    this.onPlaying(false);
  }

  close(): void {
    this.silence();
    void this.#context?.close();
    this.#context = null;
  }

  /** With the rate of the sound. Otherwise each piece is converted by itself, which can be heard. */
  #contextFor(sampleRate: number): AudioContext {
    if (this.#context?.sampleRate === sampleRate) return this.#context;
    const before = this.#context;
    // What is left of the sound before is still heard.
    if (before) setTimeout(() => void before.close(), Math.max(0, this.#next - before.currentTime) * 1000 + 200);
    this.#playing.clear();
    this.#next = 0;
    this.#context = new AudioContext({ sampleRate, latencyHint: "interactive" });
    this.#volume = new GainNode(this.#context, { gain: this.#level });
    this.#volume.connect(this.#context.destination);
    return this.#context;
  }
}

/** One list for each channel, with numbers from -1 to 1. */
export function apart(samples: Int16Array, channels: number): Float32Array<ArrayBuffer>[] {
  return Array.from({ length: channels }, (_, channel) =>
    Float32Array.from({ length: samples.length / channels }, (_, frame) => samples[frame * channels + channel]! / 32_768),
  );
}

/** Left, right, centre, low, and then those behind and at the sides, which are left and right in turn. */
export function stereoOf(samples: Int16Array, channels: number): Float32Array<ArrayBuffer>[] {
  const all = apart(samples, channels);
  if (channels < 3) return all;
  const HALF = Math.SQRT1_2;
  const [left, right, centre] = all;
  const side = (own: Float32Array, first: number) =>
    Float32Array.from(own, (sample, frame) => {
      let sum = sample + centre![frame]! * HALF;
      let weight = 1 + HALF;
      for (let channel = first; channel < channels; channel += 2) {
        sum += all[channel]![frame]! * HALF;
        weight += HALF;
      }
      return sum / weight;
    });
  return [side(left!, 4), side(right!, 5)];
}

/** How loud a piece is, from 0 to 1, for a picture of it. */
export function loudness(samples: Int16Array): number {
  let sum = 0;
  for (const sample of samples) sum += (sample / 32_768) ** 2;
  const level = Math.sqrt(sum / Math.max(1, samples.length));
  // From -60 to 0 decibels, as people hear it.
  return level === 0 ? 0 : Math.max(0, Math.min(1, 1 + (20 * Math.log10(level)) / 60));
}
