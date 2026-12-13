import type { TypeDef } from "@mixion/sdk";

export const SERVER = {
  name: "seppia.Server",
  version: 1,
  extends: ["Switchable@1", "ModelProvider@1"],
  description: "The Seppia model server. While it is on, it fills most of the graphics card",
  tags: ["system"],
  outs: {
    status: { type: "enum", options: ["stopped", "starting", "running", "failed"], default: "stopped" },
    outside: {
      type: "boolean",
      default: false,
      description: "Somebody else started it, so it can be used here, but not stopped",
    },
    busy: { type: "boolean", default: false, description: "It is answering a request" },
    waiting: { type: "integer", default: 0, description: "How many requests wait for their turn" },
  },
  events: {
    line: { description: "What the program writes", data: { text: "string" } },
  },
  calls: {
    restart: { description: "Stop it and start it again" },
  },
} as const satisfies TypeDef;
