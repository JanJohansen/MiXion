// This browser as an object with a microphone and a speaker (DESIGN 14.11). Somebody holds a
// button to speak, and pressing it stops what is being said.

import type { AudioFrame } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { reactive } from "vue";
import { loudness, type Microphone, openMicrophone, Speaker } from "./audio";

/** The end of the last word often comes after the button has been released. */
const TAIL_MS = 200;
/** The microphone stays on for a while, since it takes a moment to turn it on. */
const KEEP_MS = 30_000;
/** A link that was just made takes a moment too. */
const WANTED_MS = 3000;
const SILENCE: AudioFrame = { sampleRate: 48_000, channels: 1, samples: new Int16Array() };

type Shared = OwnedObject<DefinitionOf<"AudioStation@1">>;

export interface StationState {
  /** Somebody receives what is said. */
  isWanted: boolean;
  microphone: "off" | "opening" | "on";
  isTalking: boolean;
  isPlaying: boolean;
  /** How loud it is while somebody talks, from 0 to 1. */
  level: number;
  problem: string;
}

export class Station {
  readonly state: StationState = reactive({
    isWanted: false,
    microphone: "off",
    isTalking: false,
    isPlaying: false,
    level: 0,
    problem: "",
  });
  readonly #speaker: Speaker;
  #microphone: Microphone | null = null;
  #opening: Promise<void> | null = null;
  /** Counts the presses, so that one that is over does not go on. */
  #press = 0;
  #isHeld = false;
  /** The next frame is the first of what somebody says. */
  #isFirst = false;
  #closeTimer: ReturnType<typeof setTimeout> | undefined;
  #tailTimer: ReturnType<typeof setTimeout> | undefined;
  /** The rest of what was interrupted. */
  #isIgnoring = false;
  #isClosed = false;

  constructor(readonly object: Shared) {
    const { state } = this;
    const { ins, outs } = object;
    this.#speaker = new Speaker(
      (isPlaying) => {
        if (state.isPlaying === isPlaying) return;
        state.isPlaying = isPlaying;
        outs.isPlaying.set(isPlaying);
      },
      (problem) => (state.problem = problem),
    );
    const setVolume = () => this.#speaker.setVolume(ins.volume.value ?? 100);
    setVolume();
    ins.volume.onChange(setVolume);
    ins.audio.listen((frame, { start }) => {
      if (start) this.#isIgnoring = false;
      if (!this.#isIgnoring) this.#speaker.play(frame);
    });
    outs.audio.onDemand(({ active }) => {
      state.isWanted = active;
      if (active) return;
      // Nobody listens, so it must not be on.
      this.#finish();
      this.#turnOff();
    });
  }

  /** Must be called when somebody presses something, since browsers are silent before that. */
  allowAudio(): Promise<void> {
    return this.#speaker.allow();
  }

  /** Something from the page itself, such as a sample. */
  play(frame: AudioFrame): void {
    this.#speaker.play(frame);
  }

  /** Stops what is being said, also what is still on its way. */
  silence(): void {
    this.#speaker.silence();
    this.#isIgnoring = true;
  }

  /** Somebody begins to hold the button. */
  async press(): Promise<void> {
    if (this.#isHeld || this.#isClosed) return;
    const { state } = this;
    this.#finish();
    const press = ++this.#press;
    this.#isHeld = true;
    state.problem = "";
    this.silence();
    void this.allowAudio();
    const isOver = () => !this.#isHeld || press !== this.#press;
    try {
      // Both take a moment the first time.
      await Promise.all([this.#untilWanted(), this.#turnOn()]);
    } catch (error) {
      if (press === this.#press) {
        this.#isHeld = false;
        state.problem = (error as Error).message;
      }
      return;
    }
    if (isOver()) {
      // It was only touched, which interrupts.
      if (press === this.#press) this.object.outs.audio.write(SILENCE, { start: true, end: true });
      return;
    }
    this.#isFirst = true;
    state.isTalking = true;
    this.object.outs.isTalking.set(true);
  }

  release(): void {
    if (!this.#isHeld) return;
    this.#isHeld = false;
    if (this.state.isTalking) this.#tailTimer = setTimeout(() => this.#finish(), TAIL_MS);
    this.#closeTimer = setTimeout(() => this.#turnOff(), KEEP_MS);
  }

  async close(): Promise<void> {
    this.#isClosed = true;
    this.#isHeld = false;
    this.#finish();
    this.#turnOff();
    this.#speaker.close();
    await this.object.remove().catch(() => {});
  }

  #finish(): void {
    clearTimeout(this.#tailTimer);
    if (!this.state.isTalking) return;
    this.state.isTalking = false;
    this.state.level = 0;
    this.object.outs.isTalking.set(false);
    this.object.outs.audio.write(SILENCE, { start: this.#isFirst, end: true });
  }

  #onAudio(frame: AudioFrame): void {
    if (!this.state.isTalking) return;
    this.object.outs.audio.write(frame, { start: this.#isFirst });
    this.#isFirst = false;
    this.state.level = loudness(frame.samples);
  }

  async #untilWanted(): Promise<void> {
    for (const end = Date.now() + WANTED_MS; !this.state.isWanted; ) {
      if (Date.now() > end) throw new Error("Nobody listens to this microphone");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  #turnOn(): Promise<void> {
    clearTimeout(this.#closeTimer);
    if (this.#microphone) return Promise.resolve();
    this.state.microphone = "opening";
    return (this.#opening ??= openMicrophone(
      (frame) => this.#onAudio(frame),
      () => {
        this.#finish();
        this.#turnOff();
        this.state.problem = "The microphone was disconnected";
      },
    ).then(
      (microphone) => {
        this.#opening = null;
        this.#microphone = microphone;
        this.state.microphone = "on";
        if (this.#isClosed) this.#turnOff();
      },
      (error) => {
        this.#opening = null;
        this.state.microphone = "off";
        throw error;
      },
    ));
  }

  #turnOff(): void {
    clearTimeout(this.#closeTimer);
    this.#microphone?.stop();
    this.#microphone = null;
    if (!this.#opening) this.state.microphone = "off";
  }
}

export async function shareStation(hub: Hub, options: { key: string; name: string; internal?: boolean; ins?: { volume: number } }): Promise<Station> {
  return new Station(await hub.share("AudioStation@1", options));
}
