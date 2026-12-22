// Lets somebody talk with a page: a microphone, what writes the speech, what reads aloud, and a
// speaker. They are ordinary objects, as in a flow, but only for this page (DESIGN 14.11).

import { randomId } from "@mixion/core";
import type { DefinitionOf, Hub, LinkHandle, RemoteObject } from "@mixion/sdk";
import { reactive, watch } from "vue";
import { audioVolume } from "./frame";
import { shareStation, type Station } from "./station";

type Ear = RemoteObject<DefinitionOf<"SpeechToText@1">>;
type Mouth = RemoteObject<DefinitionOf<"TextToSpeech@1">>;

export interface LineState {
  /** What is being done with what was said. */
  ear: "idle" | "listening" | "working";
  mouth: "idle" | "working" | "speaking";
  problem: string;
  /** In seconds: until the text was written, and from the first text until the first audio. */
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
      watch(audioVolume, (volume) => void station.object.ins.volume.set(volume)),
      ear.events.transcribed.subscribe(({ text }) => onHeard(text)),
      ear.outs.status.subscribe((value) => (state.ear = value ?? "idle")),
      ear.outs.error.subscribe((problem) => tell("ear", problem)),
      ear.outs.delay.subscribe((delay) => (state.heardAfter = delay ?? 0)),
      ear.outs.usedModel.subscribe((name) => (state.heardBy = name ?? "")),
      mouth.outs.status.subscribe((value) => (state.mouth = value ?? "idle")),
      mouth.outs.error.subscribe((problem) => tell("mouth", problem)),
      mouth.outs.delay.subscribe((delay) => (state.spokeAfter = delay ?? 0)),
      mouth.outs.usedModel.subscribe((name) => (state.spokenBy = name ?? "")),
    );
    // The Audio app also removes them, if this does not arrive.
    window.addEventListener("pagehide", this.#onLeave);
  }

  static async open(hub: Hub, name: string, onHeard: (text: string) => void): Promise<VoiceLine> {
    const station = await shareStation(hub, { key: `line-${randomId()}`, name, internal: true, ins: { volume: audioVolume.value } });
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
