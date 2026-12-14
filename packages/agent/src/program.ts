// What a harness must be able to do.

import type { DefinitionOf, ValueOf } from "@mixion/sdk";

type Outs = DefinitionOf<"Session@1">["outs"];
/** What a conversation got from its agent. */
export type Definition = ValueOf<Outs["definition"]>;
export type Message = ValueOf<Outs["messages"]["items"]>;

/** A model that can answer now. */
export interface ReadyModel {
  /** Such as "http://127.0.0.1:8003/v1". */
  url: string;
  format: "openai" | "anthropic";
  /** The name to use in requests. */
  name: string;
  /** The longest conversation, in tokens. 0 if it is not known. */
  context: number;
  /** For the header "authorization: Bearer …". Empty if the server needs none. */
  token: string;
}

/** Where a harness reports an answer while it is being written. */
export interface Answer {
  text(piece: string): void;
  /** What the model thinks before it answers. */
  thinking(piece: string): void;
  /** With how long the model took to write the output, if it is known. The time before it began does not count. */
  usage(tokens: { input: number; output: number; seconds?: number }): void;
}

export interface Question {
  text: string;
  /** The whole conversation, with the question last. Only for a harness that does not save it itself. */
  messages: readonly Message[];
  model: ReadyModel;
  answer: Answer;
  /** Somebody has stopped the answer. */
  signal: AbortSignal;
}

export interface Conversation {
  /** Returns when the answer is complete, and fails if there is none. */
  ask(question: Question): Promise<void>;
  close?(): void;
}

export interface HarnessProgram {
  /** Begins a conversation, or goes on with one after a restart or when the agent has changed. */
  open(about: { key: string; definition: Definition }): Conversation | Promise<Conversation>;
}
