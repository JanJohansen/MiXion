// The standard types. Their names are reserved (DESIGN 4.5).
//
// Changing one of these affects every client, so types are added when a step in the plan
// needs them. `Flow@1` comes with the flow server.

import type { TypeDef } from "./types";

const PERMISSIONS = {
  type: "struct",
  fields: {
    share: { type: "list", items: "string", default: [] },
    read: { type: "list", items: "string", default: [] },
    control: { type: "list", items: "string", default: [] },
    create: { type: "list", items: "string", default: [] },
    record: { type: "boolean", default: false },
    admin: { type: "boolean", default: false },
  },
} as const;

export const STANDARD_TYPES = [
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
  {
    name: "Hub",
    version: 1,
    description: "The hub itself",
    tags: ["system"],
    outs: {
      version: "string",
      started: "time",
      clients: {
        type: "map",
        items: { type: "struct", fields: { name: "string", since: "time" } },
      },
      objects: "integer",
      links: "integer",
      traffic: {
        type: "struct",
        fields: {
          received: { type: "number", unit: "messages/s" },
          sent: { type: "number", unit: "messages/s" },
        },
      },
      warnings: {
        type: "list",
        items: { type: "struct", fields: { time: "time", text: "string" } },
      },
    },
    events: {
      audit: {
        description: "Somebody has controlled, linked, created or approved something",
        data: { by: "string", action: "string", target: "string", detail: { type: "string", default: "" } },
      },
    },
  },
  {
    name: "Devices",
    version: 1,
    description: "The devices that may use the hub. Only administrators can see it",
    tags: ["system"],
    outs: {
      devices: {
        type: "map",
        items: {
          type: "struct",
          fields: {
            name: "string",
            permissions: PERMISSIONS,
            approved: "time",
            seen: "time",
            online: "boolean",
          },
        },
      },
      waiting: {
        type: "map",
        items: {
          type: "struct",
          fields: {
            uid: "string",
            name: "string",
            code: "string",
            wants: PERMISSIONS,
            /** "more": an approved device that wants more than it has. */
            reason: { type: "enum", options: ["new", "no key", "more"] },
            address: "string",
            time: "time",
          },
        },
      },
    },
    calls: {
      approve: { args: { id: "string", permissions: PERMISSIONS } },
      refuse: { args: { id: "string" } },
      change: { args: { uid: "string", permissions: PERMISSIONS } },
      remove: { args: { uid: "string" } },
      add: {
        description: "Approve a device in advance. The key must be given to the device",
        args: { uid: "string", name: "string", permissions: PERMISSIONS },
        result: { key: "string" },
      },
      newKey: { args: { uid: "string" }, result: { key: "string" } },
    },
  },
] as const satisfies readonly TypeDef[];
