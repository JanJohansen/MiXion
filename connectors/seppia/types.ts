import type { TypeDef } from "@mixion/sdk";

export const SERVER = {
  name: "seppia.Server",
  version: 2,
  extends: "ModelProvider@1",
  description: "Seppia, a server with language models. While it runs, it fills most of the graphics card",
  icon: "hard-drives",
  tags: ["system"],
  ins: {
    mode: {
      type: "enum",
      options: ["off", "auto", "on"],
      default: "auto",
      description: "With auto, it starts when somebody asks a question, and stops when it is not used",
    },
    stopAfter: {
      type: "integer",
      min: 0,
      max: 1440,
      unit: "min",
      default: 30,
      description: "With auto, how long it runs without being used. With 0, it does not stop by itself",
    },
  },
  outs: {
    status: { type: "enum", options: ["stopped", "starting", "running", "error"], default: "stopped", description: "How the program works now" },
    outside: {
      type: "boolean",
      default: false,
      description: "Somebody else started it, so it can be used here, but not stopped",
    },
    busy: { type: "boolean", default: false, description: "It is answering a request" },
    waiting: { type: "integer", default: 0, description: "How many requests wait for their turn" },
    speed: { type: "number", default: 0, unit: "tokens/s", description: "Of the latest answer, also if it was stopped. 0 before the first" },
  },
  events: {
    line: { description: "What the program writes", data: { text: { type: "string", description: "The line" } } },
  },
  calls: {
    restart: { description: "Stop it and start it again" },
  },
} as const satisfies TypeDef;
