// What a harness must be able to do.

import type { Json } from "@mixion/core";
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
  /** It can see pictures. */
  images: boolean;
  /** How much it can be told to think, such as "off" and "high". Empty if that cannot be chosen. */
  thinking: readonly string[];
  /** For the header "authorization: Bearer …". Empty if the server needs none. */
  token: string;
}

/** What a person has sent with a question. */
export interface Picture {
  /** Such as "image/jpeg". */
  type: string;
  /** In base64. */
  data: string;
}

/** A function or a script that an agent has written, for a person to read and save. */
export interface WrittenCode {
  kind: "function" | "script";
  name: string;
  /** The ports, as in a type. */
  ins: Record<string, Json>;
  outs: Record<string, Json>;
  events: Record<string, Json>;
  calls: Record<string, Json>;
  code: string;
}

/** Asks a person, and fails with a reason for the model if the answer is no. Returns the answer. */
export type Allow = (request: {
  title: string;
  text: string;
  /** Once somebody has said "always", the same kind is not asked about again in the conversation. */
  kind: string;
  /** Only somebody with the permission `system` may answer. */
  needsSystem: boolean;
  /** It is asked about each time, and nobody can say "always". */
  isOnce?: boolean;
  /** Only somebody with the permission `code` can save it. The answer is its type. */
  code?: WrittenCode;
}) => Promise<string | void>;

/** A tool of MiXion's own. A harness gives it to the model in its own way. */
export interface AgentTool {
  name: string;
  description: string;
  /** JSON Schema. */
  parameters: { type: "object"; properties: Record<string, object>; required: string[] };
  /** It can change something, and not only read. */
  isChange?: boolean;
  /** What a use of it does, for people. It is also shown if it is not done. */
  describe(args: Record<string, unknown>): string;
  /** Returns a text for the model, also when it fails. */
  run(args: Record<string, unknown>, allow: Allow): Promise<string>;
}

/** What an agent may do now. A change counts from the next question. */
export interface Access {
  /** The harness's own tools, for files and commands. With "ask", it calls `allow` before each use. */
  ownTools: "off" | "ask" | "on";
  /** Where it works with files. Empty if the harness should choose. */
  folder: string;
  /** For MiXion's objects. */
  tools: readonly AgentTool[];
  /** Those that have been chosen for the agent. It may read them without asking. */
  skills: readonly SkillFolder[];
}

/** A folder with the file SKILL.md, and perhaps others. */
export interface SkillFolder {
  name: string;
  folder: string;
}

/** A tool that is being used. */
export interface ToolUse {
  done(output: string): void;
  failed(message: string): void;
}

/** Something that only a person can answer. */
export interface PersonRequest {
  title: string;
  text?: string;
  /** Any text can be the answer if there are none. */
  options?: string[];
  suggestion?: string;
  needsSystem?: boolean;
  code?: WrittenCode;
}

/** Where a harness reports an answer while it is being written. */
export interface Answer {
  text(piece: string): void;
  /** What the model thinks before it answers. */
  thinking(piece: string): void;
  /** The model has begun to use a tool. What it writes afterwards is another message. */
  tool(name: string, args: Record<string, unknown>): ToolUse;
  /** With how long the model took to write the output, if it is known. The time before it began does not count. */
  usage(tokens: { input: number; output: number; seconds?: number }): void;
}

export interface Question {
  /** It can be empty if there are pictures. */
  text: string;
  /** Those of this question. There are none if the model cannot see. */
  pictures: readonly Picture[];
  /** One of those in `messages`, by its name. Null if it is gone. */
  pictureOf(name: string): Picture | null;
  /** One of those in `model.thinking`, or empty to let the model do as it usually does. */
  thinking: string;
  /** The whole conversation, with the question last. Only for a harness that does not save it itself. */
  messages: readonly Message[];
  model: ReadyModel;
  /** The question has been asked before, and what came after it should be forgotten. */
  isRetry: boolean;
  access: Access;
  answer: Answer;
  allow: Allow;
  /** Waits for a person, for as long as it takes. An empty answer is a no. */
  request(request: PersonRequest): Promise<string>;
  /** Somebody has stopped the answer. */
  signal: AbortSignal;
}

export interface Conversation {
  /** Returns when the answer is complete, and fails if there is none. */
  ask(question: Question): Promise<void>;
  /** It is not used for now, and may go on later. */
  close?(): void;
}

export interface HarnessProgram {
  /** Begins a conversation, or goes on with one after a restart or when the agent has changed. */
  open(about: { key: string; agent: string; definition: Definition }): Conversation | Promise<Conversation>;
  /** The conversation has been removed, with everything that the harness has saved about it. */
  forget?(key: string): void | Promise<void>;
}
