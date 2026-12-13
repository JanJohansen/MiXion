// The standard types. Their names are reserved (DESIGN 4.5).
//
// Changing one of these affects every client, so types are added when a step in the plan
// needs them. `Hub@1` comes with the hub, and `Flow@1` with the flow server.

import type { TypeDef } from "./types";

export const STANDARD_TYPES: readonly TypeDef[] = [
  {
    name: "Switchable",
    version: 1,
    description: "Something that can be switched on and off",
    ins: { on: "boolean" },
    outs: { on: "boolean" },
  },
  {
    name: "Lamp",
    version: 1,
    extends: "Switchable@1",
    description: "A light with adjustable brightness",
    tags: ["light"],
    ins: { brightness: { type: "number", min: 0, max: 100, unit: "%", default: 100 } },
    outs: { brightness: { type: "number", min: 0, max: 100, unit: "%" } },
    events: { overheated: { data: { temperature: { type: "number", unit: "°C" } } } },
    calls: { identify: { description: "Blink so a person can find it" } },
  },
  {
    name: "TemperatureSensor",
    version: 1,
    description: "Measures a temperature",
    tags: ["sensor"],
    outs: { temperature: { type: "number", unit: "°C" } },
  },
  {
    name: "AudioSource",
    version: 1,
    description: "Something that produces sound, such as a microphone",
    tags: ["audio"],
    outs: { audio: "audio" },
  },
  {
    name: "Collection",
    version: 1,
    description: "A long list that is read in pages",
    outs: {
      count: "integer",
      revision: "integer",
      live: { type: "boolean", default: false },
    },
    calls: {
      query: {
        args: {
          search: { type: "string", default: "" },
          sort: { type: "string", default: "" },
          cursor: { type: "string", default: "" },
          limit: { type: "integer", min: 1, max: 200, default: 50 },
        },
        result: { items: { type: "list", items: "any" }, next: "string" },
      },
      get: { args: { id: "string" }, result: { item: "any" } },
    },
  },
];
