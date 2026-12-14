// The standard types. Their names are reserved (DESIGN 4.5).
//
// Changing one of these affects every client, so types are added when a step in the plan
// needs them.

import type { TypeDef } from "./types";

const PERMISSIONS = {
  type: "struct",
  fields: {
    share: { type: "list", items: "string", default: [] },
    read: { type: "list", items: "string", default: [] },
    control: { type: "list", items: "string", default: [] },
    create: { type: "list", items: "string", default: [] },
    record: { type: "boolean", default: false },
    code: { type: "boolean", default: false },
    admin: { type: "boolean", default: false },
  },
} as const;

/** What a flow consists of. Nodes and links are maps, so that a change is sent as a patch. */
const FLOW = {
  type: "struct",
  fields: {
    nodes: {
      type: "map",
      default: {},
      items: {
        type: "struct",
        fields: {
          object: { type: "string", default: "", description: "The id of an object that exists" },
          create: { type: "string", default: "", description: "Or the type of one to create" },
          name: { type: "string", default: "" },
          /** Any value can be wrong while somebody is editing. It is checked when deploying. */
          ins: { type: "map", items: "any", default: {}, description: "Values for a created object" },
          shown: {
            type: "list",
            items: "string",
            default: [],
            description: "The settings that an editor shows as inputs",
          },
        },
      },
    },
    links: {
      type: "map",
      default: {},
      items: {
        type: "struct",
        fields: {
          from: { type: "string", description: 'A node and its out or event, such as "motion.active"' },
          to: { type: "string", description: 'A node and its in or call, such as "delay.input"' },
          exclusive: { type: "boolean", default: false },
        },
      },
    },
    layout: { type: "map", default: {}, items: { type: "list", items: "number" } },
  },
} as const;

/** What a function block consists of. The ports are written as in a type. */
const CODE = {
  ins: { type: "map", items: "any" },
  outs: { type: "map", items: "any" },
  code: "string",
} as const;
const SCRIPT = {
  ...CODE,
  events: { type: "map", items: "any", default: {} },
  calls: { type: "map", items: "any", default: {} },
} as const;

/** By name, the newest version and the earlier ones. */
const versionsOf = <const F>(fields: F) =>
  ({
    type: "map",
    default: {},
    items: {
      type: "struct",
      fields: {
        type: { type: "string", description: "The type with its newest version" },
        ...fields,
        old: {
          type: "map",
          items: { type: "struct", fields },
          default: {},
          description: "Earlier versions that flows still use, by number",
        },
      },
    },
  }) as const;

export const STANDARD_TYPES = [
  {
    name: "Switchable",
    version: 1,
    description: "Something that can be switched on and off",
    ins: { on: "boolean" },
    outs: { on: "boolean" },
    calls: { toggle: { description: "Switch it on if it is off, and off if it is on" } },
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
  {
    name: "Plugins",
    version: 1,
    description: "Approves, starts and stops plugins. It needs the permission `admin`",
    tags: ["system"],
    outs: {
      settings: {
        type: "map",
        default: {},
        description: "What the programs of plugins must know",
        items: {
          type: "struct",
          fields: {
            fields: { type: "map", items: "any", description: "The type of each setting" },
            values: { type: "map", items: "any", description: "Without those that are secret" },
            secrets: { type: "list", items: "string", description: "The settings that are secret" },
            stored: { type: "list", items: "string", description: "The secrets that have been filled in" },
            missing: { type: "list", items: "string", description: "The settings that the program cannot start without" },
            canDetect: { type: "boolean", default: false, description: "It can look for values by itself" },
            isDetecting: { type: "boolean", default: false, description: "It is looking now" },
            choices: {
              type: "map",
              default: {},
              description: "What was found for each setting. Empty before it has looked",
              items: {
                type: "list",
                items: {
                  type: "struct",
                  fields: {
                    value: "any",
                    label: "string",
                    detail: { type: "string", default: "" },
                    warning: { type: "string", default: "", description: "Why it may not work" },
                  },
                },
              },
            },
            problem: { type: "string", default: "", description: "Why it could not look" },
          },
        },
      },
    },
    calls: {
      approve: {
        description: "Let a plugin run. It is refused if the plugin asks for something else than was seen",
        args: { plugin: "string", asksFor: { type: "list", items: "string" }, parts: { type: "list", items: "string" } },
      },
      turnOn: { description: "Use a plugin that has been turned off", args: { plugin: "string" } },
      turnOff: { description: "Stop a plugin until it is turned on again", args: { plugin: "string" } },
      restart: { description: "Restart the program of a plugin", args: { plugin: "string" } },
      configure: {
        description: "Change settings of a plugin, and restart its program. Those that are not mentioned are kept",
        args: {
          plugin: "string",
          values: { type: "map", items: "any" },
          clear: { type: "list", items: "string", default: [], description: "Settings to forget" },
        },
      },
      detect: {
        description: "Look for values for the settings of a plugin. It fills in what is empty, if there is one choice",
        args: { plugin: "string" },
      },
      refresh: { description: "Look for plugins that have been added, changed or removed" },
      restartAll: { description: "Restart the hub, the Host and all programs" },
    },
  },
  {
    name: "Flow",
    version: 1,
    description: "Nodes and links that together do a job",
    ins: {
      draft: { ...FLOW, default: { nodes: {}, links: {}, layout: {} } },
      autostart: { type: "boolean", default: true },
    },
    outs: {
      active: FLOW,
      deployedBy: { type: "struct", fields: { device: "string", user: { type: "string", default: "" } } },
      status: { type: "enum", options: ["stopped", "starting", "running", "problem"], persist: false },
      problems: {
        type: "map",
        items: "string",
        persist: false,
        description: 'By place, such as "nodes.lamp", or "draft.links.l1" if it prevents a deploy',
      },
    },
    calls: {
      deploy: { description: "Check the draft, and run it instead of the active flow" },
      start: {},
      stop: {},
    },
  },
  {
    name: "Recorder",
    version: 1,
    description: "Stores the history of selected ports",
    tags: ["system"],
    ins: {
      rules: {
        type: "map",
        default: {},
        description: "What to record. If several rules select a port, it gets the most that any of them gives",
        items: {
          type: "struct",
          fields: {
            select: {
              type: "struct",
              description: "One port of an object, or of every object with a type and labels",
              fields: {
                port: { type: "string", description: 'Such as "outs.temperature"' },
                object: { type: "string", default: "" },
                type: { type: "string", default: "", description: "Also includes the types that extend it" },
                labels: { type: "map", items: "string", default: {} },
              },
            },
            minInterval: {
              type: "number",
              min: 0,
              max: 86400,
              unit: "s",
              default: 0,
              description: "The shortest time between two values. Every event is stored",
            },
            keepDays: { type: "integer", min: 1, max: 36500, unit: "days", default: 30 },
          },
        },
      },
    },
    outs: {
      rules: {
        type: "map",
        default: {},
        description: "What has become of each rule",
        items: {
          type: "struct",
          fields: {
            ports: { type: "integer", description: "How many ports it selects" },
            problem: { type: "string", default: "" },
            createdBy: { type: "struct", fields: { device: "string", user: { type: "string", default: "" } } },
          },
        },
      },
      ports: { type: "integer", persist: false, description: "How many ports are being recorded" },
      size: { type: "number", unit: "MB", persist: false, description: "How much space the history takes" },
    },
    calls: {
      forget: {
        description: "Delete the history of a port. If a rule selects the port, it starts again from now",
        args: { object: "string", port: "string" },
      },
    },
  },
  {
    name: "ModelProvider",
    version: 1,
    description: "Answers requests to AI models",
    tags: ["ai"],
    outs: {
      models: {
        type: "map",
        default: {},
        description: "By the name that is used in requests",
        items: {
          type: "struct",
          fields: {
            name: "string",
            context: { type: "integer", default: 0, description: "The longest conversation, in tokens. 0 if not known" },
            images: { type: "boolean", default: false, description: "Whether it can see pictures" },
          },
        },
      },
      format: {
        type: "enum",
        options: ["openai", "anthropic"],
        default: "openai",
        description: "Whose format the requests have",
      },
      url: { type: "string", default: "", description: "Where programs on the same machine can reach it" },
      problem: { type: "string", default: "", description: "Why it does not work" },
    },
    calls: {
      prepare: {
        description:
          "Make it ready for a question, and start it if that is needed. If it is not ready after a while, call it again",
        result: { isReady: "boolean" },
      },
    },
  },
  {
    name: "Functions",
    version: 1,
    description: "Function blocks and scripts, with their code. They need the permission `code`",
    tags: ["system"],
    outs: {
      functions: versionsOf(CODE),
      scripts: versionsOf(SCRIPT),
    },
    calls: {
      save: {
        description: "Make a function, or a new version of it. Flows keep the version that they have",
        args: { name: "string", ...CODE },
        result: { type: "string" },
      },
      saveScript: {
        description: "The same for a script",
        args: { name: "string", ...SCRIPT },
        result: { type: "string" },
      },
      remove: { description: "Remove a function or script that no flow has", args: { name: "string" } },
    },
  },
] as const satisfies readonly TypeDef[];
