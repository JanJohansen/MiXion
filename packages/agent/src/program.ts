// What a harness type must be able to do.

import type { Json } from "@mixion/core";
import type { SessionEntry } from "./entries";

/** What a harness type needs of the agent to begin. */
export interface Definition {
  name: string;
  model: { provider: string; name?: string };
  instructions: string;
  thinking: string;
}

/** A model that can answer now. */
export interface ReadyModel {
  /** Such as "http://127.0.0.1:8003/v1". */
  url: string;
  format: "openai" | "anthropic";
  /** The name to use in requests. */
  name: string;
  /** The context length, in tokens. 0 if it is not known. */
  context: number;
  /** It can see pictures. */
  images: boolean;
  /** How much it can be told to think, such as "off" and "high". Empty if that cannot be chosen. */
  thinking: readonly string[];
  /** For the header "authorization: Bearer …". Empty if the server needs none. */
  token: string;
}

/** What a person has sent with a message. */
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
  /** The call outputs. */
  callers: Record<string, Json>;
  code: string;
}

/** Asks a person, and fails with a reason for the model if the answer is no. Returns the answer. */
export type Allow = (request: {
  title: string;
  text: string;
  /** Once somebody has said "always", the same kind is not asked about again in the session. */
  kind: string;
  /** Only somebody with the permission `system` may answer. */
  needsSystem: boolean;
  /** It is asked about each time, and nobody can say "always". */
  isOnce?: boolean;
  /** Only somebody with the permission `code` can save it. The answer is its type. */
  code?: WrittenCode;
}) => Promise<string | void>;

/** A tool of MiXion's own. A harness type gives it to the model in its own way. */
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

/** What an agent may do now. A change counts from the next turn. */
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

/** Where a harness type reports an answer while it is being written. */
export interface Answer {
  text(part: string): void;
  /** What the model thinks before it answers. */
  thinking(part: string): void;
  /** The model has begun to use a tool. What it writes afterwards is another message. */
  tool(name: string, args: Record<string, unknown>): ToolUse;
  /** With how long the model took to write the output, if it is known. The time before it began does not count. */
  usage(tokens: { input: number; output: number; seconds?: number }): void;
  /** What the model gets before the messages. It is only saved when it is not the same as before. */
  systemPrompt(text: string): void;
  /** The model does not get what came before the entry `firstKept` any more, but this text. */
  summary(text: string, firstKept: string): void;
  /** What only this harness type needs to go on, by its name. */
  data(name: string, items: readonly Json[]): void;
}

/** The work from a message until the answer is complete. */
export interface Turn {
  /** That of its entries. */
  id: string;
  /** It can be empty if there are pictures. */
  text: string;
  /** Those of this message. */
  pictures: readonly Picture[];
  /** One of those in the entries, by its name. Null if it is gone. */
  pictureOf(name: string): Picture | null;
  /** One of those in `model.thinking`, or empty to let the model do as it usually does. */
  thinking: string;
  /** What the model should get, with the message last. */
  entries: readonly SessionEntry[];
  model: ReadyModel;
  /** The message has been sent before, and what came after it should be forgotten. */
  isRetry: boolean;
  access: Access;
  answer: Answer;
  allow: Allow;
  /** Waits for a person, for as long as it takes. An empty answer is a no. */
  request(request: PersonRequest): Promise<string>;
  /** Returns when everything so far is in the session, which must be true before something is done. */
  saved(): Promise<void>;
  /** Somebody has stopped the turn. */
  signal: AbortSignal;
}

/** The work of one harness type with one session. */
export interface Work {
  /** Returns when the answer is complete, and fails if there is none. */
  run(turn: Turn): Promise<void>;
  /** It is not used for now, and may go on later. */
  close?(): void;
}

export interface HarnessProgram {
  /**
   * Begins to work with a session, or goes on with one after a restart or when the agent has changed.
   * `entries` returns everything in the session, also what other harness types have added.
   */
  open(about: {
    agent: string;
    definition: Definition;
    entries(): readonly SessionEntry[];
    pictureOf(name: string): Picture | null;
  }): Work | Promise<Work>;
}
