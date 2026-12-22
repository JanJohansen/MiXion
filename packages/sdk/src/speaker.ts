// Plays the frames of an `audio` stream in a page (DESIGN 13.3).

import type { AudioFrame } from "@mixion/core";

/** So much is kept ready, so that a frame that is late makes no hole. */
const MARGIN = 0.08;

/** Plays frames one after another. */
export class Speaker {
  #context: AudioContext | null = null;
  #volume: GainNode | null = null;
  #level = 1;
  /** When the next frame begins, in the time of the context. */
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

  /** In seconds: what has been given and is not heard yet. */
  get ahead(): number {
    return this.#context ? Math.max(0, this.#next - this.#context.currentTime) : 0;
  }

  setVolume(percent: number): void {
    this.#level = percent / 100;
    if (this.#volume) this.#volume.gain.value = this.#level;
  }

  play({ sampleRate, channels, samples }: AudioFrame): void {
    if (samples.length === 0) return;
    const context = this.#contextFor(sampleRate);
    if (context.state === "suspended") {
      this.onProblem("The browser allows no audio before somebody has pressed something here");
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

  /** With the rate of the audio. Otherwise each frame is converted by itself, which can be heard. */
  #contextFor(sampleRate: number): AudioContext {
    if (this.#context?.sampleRate === sampleRate) return this.#context;
    const before = this.#context;
    // What is left of the audio before is still heard.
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
