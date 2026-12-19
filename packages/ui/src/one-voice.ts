// Every page and app in a browser has a voice of its own. This lets them know about each other, so that
// only one of them reads aloud at a time, and any of them can stop it (DESIGN 14.11).

import { randomId } from "@mixion/core";
import { computed, shallowReactive } from "vue";

type Message =
  /** Somebody uses another voice now. With a conversation, only those that read that one are meant. */
  | { kind: "leave"; session?: string }
  | { kind: "hush" }
  | { kind: "speaks"; from: string; isSpeaking: boolean }
  /** From a page that has just been opened. */
  | { kind: "who" };

export interface OwnVoice {
  isSpeaking(): boolean;
  /** The conversation whose answers it reads, if there is one. */
  reads(): string | null;
  /** Stops what is being read aloud. */
  hush(): void;
  /** Also reads nothing more, until somebody uses it again. */
  leave(): void;
}

export class OtherVoices {
  readonly #channel = new BroadcastChannel("mixion-voice");
  readonly #id = randomId();
  readonly #speaking = shallowReactive(new Set<string>());
  /** Another page or app in this browser reads something aloud. */
  readonly isSpeaking = computed(() => this.#speaking.size > 0);

  constructor(readonly own: OwnVoice) {
    this.#channel.onmessage = ({ data }: MessageEvent<Message>) => this.#hear(data);
    this.#send({ kind: "who" });
  }

  /** Somebody uses this voice now. */
  leave(): void {
    this.#send({ kind: "leave" });
  }
  /** The answers in this conversation are not for any voice. */
  leaveSession(session: string): void {
    this.#send({ kind: "leave", session });
  }
  hush(): void {
    this.#send({ kind: "hush" });
  }
  /** Must be called each time that this voice begins or stops. */
  tell(isSpeaking = this.own.isSpeaking()): void {
    this.#send({ kind: "speaks", from: this.#id, isSpeaking });
  }
  close(): void {
    this.tell(false);
    this.#channel.close();
  }

  #send(message: Message): void {
    this.#channel.postMessage(message);
  }
  #hear(message: Message): void {
    const { own } = this;
    if (message.kind === "hush") own.hush();
    else if (message.kind === "leave") {
      if (!message.session || message.session === own.reads()) own.leave();
    } else if (message.kind === "who") {
      if (own.isSpeaking()) this.tell();
    } else if (message.isSpeaking) this.#speaking.add(message.from);
    else this.#speaking.delete(message.from);
  }
}
