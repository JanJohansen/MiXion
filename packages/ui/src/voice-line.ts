// Lets somebody talk with a page: a microphone, what writes the speech, what reads aloud, and a
// speaker. They are ordinary objects, as in a flow, but only for this page (DESIGN 14.11).

import { randomId, type Sound } from "@mixion/core";
import type { DefinitionOf, Hub, LinkHandle, RemoteObject } from "@mixion/sdk";
import { reactive } from "vue";
import { shareStation, type Station } from "./station";

type Ear = RemoteObject<DefinitionOf<"SpeechToText@1">>;
type Mouth = RemoteObject<DefinitionOf<"TextToSpeech@1">>;

export interface LineState {
  /** What is being done with what was said. */
  ear: "idle" | "listening" | "working";
  mouth: "idle" | "working" | "speaking";
  problem: string;
  /** In seconds: until the text was written, and from the first text until the first sound. */
  heardAfter: number;
  spokeAfter: number;
  heardBy: string;
  spokenBy: string;
}

export class VoiceLine {
  readonly state: LineState = reactive({
    ear: "idle",
    mouth: "idle",
    problem: "",
    heardAfter: 0,
    spokeAfter: 0,
    heardBy: "",
    spokenBy: "",
  });
  #reading: { from: string; link: Promise<LinkHandle | null> } | null = null;
  readonly #stops: (() => void)[] = [];
  readonly #onLeave = () => void this.close();

  private constructor(
    readonly hub: Hub,
    readonly station: Station,
    readonly ear: Ear,
    readonly mouth: Mouth,
    onHeard: (text: string) => void,
  ) {
    const { state } = this;
    const problems = { ear: "", mouth: "" };
    const tell = (part: "ear" | "mouth", problem: string | null) => {
      problems[part] = problem ?? "";
      state.problem = problems.ear || problems.mouth;
    };
    this.#stops.push(
      ear.events.heard.subscribe(({ text }) => onHeard(text)),
      ear.outs.state.subscribe((value) => (state.ear = value ?? "idle")),
      ear.outs.problem.subscribe((problem) => tell("ear", problem)),
      ear.outs.delay.subscribe((delay) => (state.heardAfter = delay ?? 0)),
      ear.outs.usedModel.subscribe((name) => (state.heardBy = name ?? "")),
      mouth.outs.state.subscribe((value) => (state.mouth = value ?? "idle")),
      mouth.outs.problem.subscribe((problem) => tell("mouth", problem)),
      mouth.outs.delay.subscribe((delay) => (state.spokeAfter = delay ?? 0)),
      mouth.outs.usedModel.subscribe((name) => (state.spokenBy = name ?? "")),
    );
    // The Audio app also removes them, if this does not arrive.
    window.addEventListener("pagehide", this.#onLeave);
  }

  static async open(hub: Hub, name: string, onHeard: (text: string) => void): Promise<VoiceLine> {
    const station = await shareStation(hub, { key: `line-${randomId()}`, name, internal: true });
    const parent = station.object.id;
    const made: RemoteObject<any>[] = [];
    try {
      const ear = await hub.create("SpeechToText@1", { parent, internal: true });
      made.push(ear);
      const mouth = await hub.create("TextToSpeech@1", { parent, internal: true });
      made.push(mouth);
      await Promise.all([
        hub.link(station.object.outs.audio, ear.ins.audio),
        hub.link(mouth.outs.audio, station.object.ins.audio),
      ]);
      return new VoiceLine(hub, station, ear as Ear, mouth as Mouth, onHeard);
    } catch (error) {
      await Promise.allSettled([...made.map((object) => hub.removeObject(object.id)), station.close()]);
      throw error;
    }
  }

  /** Somebody begins to speak, and interrupts. */
  press(): void {
    this.hush();
    void this.station.press();
  }

  release(): void {
    this.station.release();
  }

  /** Stops what is being read aloud. The next text is read again. */
  hush(): void {
    this.station.silence();
    this.mouth.calls.stop().catch(() => {});
  }

  /** Reads this stream of text aloud from now on, or nothing. */
  async read(from: string | null): Promise<void> {
    if (this.#reading?.from === from || (!from && !this.#reading)) return;
    const before = this.#reading;
    const link = (async () => {
      await (await before?.link)?.remove().catch(() => {});
      return from ? this.hub.link(from, this.mouth.ins.text) : null;
    })();
    this.#reading = from ? { from, link } : null;
    try {
      await link;
    } catch (error) {
      if (this.#reading?.link === link) this.#reading = null;
      throw error;
    }
  }

  say(text: string): Promise<unknown> {
    return this.mouth.calls.say({ text });
  }

  async close(): Promise<void> {
    window.removeEventListener("pagehide", this.#onLeave);
    for (const stop of this.#stops.splice(0)) stop();
    await Promise.allSettled([this.hub.removeObject(this.ear.id), this.hub.removeObject(this.mouth.id), this.station.close()]);
  }
}

/** Sound that waits for too long is thrown away, so it is not sent all at once. */
const PIECE_SECONDS = 0.5;
const PIECE_MS = 10;
/** The model may have to start first. */
const LONGEST_MS = 60_000;

/** What is said in a recording, written by the same node that hears people. */
export async function transcribe(hub: Hub, sound: Sound): Promise<string> {
  const source = await hub.share("AudioStation@1", { key: `recording-${randomId()}`, name: "A recording", internal: true });
  let ear: Ear | null = null;
  try {
    ear = (await hub.create("SpeechToText@1", { parent: source.id, internal: true })) as Ear;
    const { outs, events, ins } = ear;
    const { audio } = source.outs;
    const text = new Promise<string>((resolve, reject) => {
      setTimeout(() => reject(new Error("Writing the text takes too long")), LONGEST_MS);
      events.heard.subscribe(({ text }) => resolve(text));
      outs.problem.subscribe((problem) => problem && reject(new Error(problem)));
    });
    text.catch(() => {});
    const write = async () => {
      const { sampleRate, channels, samples } = sound;
      const size = Math.round(sampleRate * PIECE_SECONDS) * channels;
      for (let at = 0; at < samples.length; at += size) {
        const piece = { sampleRate, channels, samples: samples.slice(at, at + size) };
        audio.write(piece, { start: at === 0, end: at + size >= samples.length });
        await new Promise((resolve) => setTimeout(resolve, PIECE_MS));
      }
    };
    audio.onDemand(({ active }) => void (active && write()));
    await hub.link(audio, ins.audio);
    return await text;
  } finally {
    if (ear) void hub.removeObject(ear.id).catch(() => {});
    void source.remove().catch(() => {});
  }
}
