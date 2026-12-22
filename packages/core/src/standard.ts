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
    use: { type: "list", items: "string", default: [] },
    edit: { type: "list", items: "string", default: [] },
    create: { type: "list", items: "string", default: [] },
    act: { type: "list", items: "string", default: [] },
    record: { type: "boolean", default: false },
    code: { type: "boolean", default: false },
    system: { type: "boolean", default: false },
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
  icon: { type: "string", default: "", description: "The name of an icon. Without one, a new version has that of the version before" },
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

/** What an agent may do with objects. */
const RULES = {
  type: "map",
  items: {
    type: "struct",
    fields: {
      select: {
        type: "struct",
        default: {},
        description: "Everything that is given must fit. Without any of it, the rule is for all objects",
        fields: {
          object: { type: "string", default: "" },
          type: { type: "string", default: "", description: "Such as Lamp or homeassistant.*" },
          labels: { type: "map", items: "string", default: {} },
        },
      },
      access: {
        type: "enum",
        options: ["none", "read", "ask", "use"],
        description: "Ask is reading, and asking a person before each change",
      },
    },
  },
} as const;

/** What something asks people. */
const REQUESTS = {
  type: "map",
  default: {},
  persist: false,
  detail: true,
  description: "What it asks a person, who answers with the call `reply`",
  items: {
    type: "struct",
    fields: {
      title: "string",
      text: { type: "string", default: "" },
      options: { type: "list", items: "string", default: [], description: "Empty if any text can be the answer" },
      suggestion: { type: "string", default: "" },
      needsSystem: { type: "boolean", default: false, description: "Only for those with the permission `system`" },
      code: {
        type: "map",
        items: "any",
        default: {},
        description:
          "A function or a script that somebody with the permission `code` may save: `kind`, `name`, and what `save` of Functions needs. The answer is its type",
      },
      time: "time",
    },
  },
} as const;

const REPLY = {
  detail: true,
  description: "Answer a request. An empty answer is a no",
  args: { request: "string", answer: { type: "string", default: "" } },
} as const;

/** A file that people can read and change through its object. */
const FILE_OUTS = {
  text: { type: "string", default: "", description: "What the file has" },
  version: { type: "string", default: "", detail: true, description: "Another one each time that the text is changed" },
  file: { type: "string", default: "", detail: true, description: "Where it is" },
  canEdit: { type: "boolean", default: false, detail: true, description: "It can be changed and removed in MiXion" },
} as const;
const FILE_CALLS = {
  save: {
    detail: true,
    description: "Replace the text. With a version, this fails if somebody has changed it since",
    args: { text: "string", version: { type: "string", default: "" } },
  },
  remove: { detail: true, description: "Move it to the trash, which is a folder where its owner keeps its files" },
} as const;

/** One of the models of a provider. */
const MODEL = {
  type: "struct",
  fields: {
    provider: { type: "ref", of: "ModelProvider@1" },
    name: { type: "string", default: "", description: "Without one, the first model of the provider" },
  },
} as const;

/** For a model that can see. The hub refuses a call with more than 1 MB. */
const PICTURES = {
  type: "list",
  items: { type: "struct", fields: { data: { type: "string", description: "A JPEG, PNG, WebP or GIF in base64" } } },
  default: [],
  description: "At most 4, for a model that can see. A call can have 1 MB in all",
} as const;

/** The choice of one conversation. */
const READ_ALOUD = {
  type: "enum",
  options: ["agent", "always", "never"],
  default: "agent",
  description: "Whether Chat reads its answers aloud, or does as its agent says",
} as const;

/** What started a conversation. The node is empty if it was a person. */
const STARTED_BY = {
  type: "struct",
  fields: {
    client: { type: "string", default: "" },
    user: { type: "string", default: "" },
    node: { type: "string", default: "", description: "The node of the flow that started it" },
  },
} as const;

/** Chooses conversations. Everything that is given must fit, and what is empty fits everything. */
const SELECT_SESSIONS = {
  type: "struct",
  fields: {
    startedBy: { type: "string", default: "", description: '"person" or "flow"' },
    node: { type: "string", default: "" },
    agent: { type: "string", default: "" },
    model: { type: "string", default: "", description: "The name of a model, or the id of its provider" },
    harness: { type: "string", default: "" },
  },
} as const;

/** The tiles of a dashboard are maps too, so that two people can change it at the same time. */
const DASHBOARD = {
  type: "struct",
  fields: {
    look: { type: "enum", options: ["grid", "free"], default: "grid" },
    tiles: {
      type: "map",
      default: {},
      items: {
        type: "struct",
        fields: {
          kind: { type: "string", description: "What it looks like, such as \"object\" or \"value\". \"button\" and \"text\" are ports of the dashboard, for flows. A \"panel\" holds other tiles, and can be closed" },
          panel: { type: "string", default: "", description: "The id of the panel that it is in. Its place is then counted from the corner of the panel" },
          object: { type: "string", default: "", description: "The id of what it shows" },
          port: { type: "string", default: "", description: "Or only this port of it, such as \"outs.temperature\". For a button or text: the port of the dashboard, such as \"events.goodNight\" or \"ins.message\"" },
          ports: { type: "list", items: "string", default: [], description: "For a graph: each line, such as \"garden/sensor#outs.temperature\"" },
          hours: { type: "number", default: 24, description: "For a graph: how far back it begins" },
          name: { type: "string", default: "", description: "If it is not that of the object" },
          icon: { type: "string", default: "", description: "If it is not that of the type" },
        },
      },
    },
    grid: { type: "map", default: {}, items: { type: "list", items: "integer" }, description: "Column, row, width and height, in cells" },
    free: { type: "map", default: {}, items: { type: "list", items: "number" }, description: "x, y, width and height, in pixels" },
  },
} as const;

export const STANDARD_TYPES = [
  {
    name: "Switchable",
    version: 1,
    description: "Something that can be switched on and off",
    icon: "power",
    ins: { on: "boolean" },
    outs: { on: "boolean" },
    calls: { toggle: { description: "Switch it on if it is off, and off if it is on" } },
  },
  {
    name: "Lamp",
    version: 1,
    extends: "Switchable@1",
    description: "A light with adjustable brightness",
    icon: "lightbulb",
    tags: ["light"],
    ins: { brightness: { type: "number", min: 0, max: 100, unit: "%", default: 100 } },
    outs: { brightness: { type: "number", min: 0, max: 100, unit: "%", description: "0 while the lamp is off" } },
    events: { overheated: { data: { temperature: { type: "number", unit: "°C" } } } },
    calls: { identify: { description: "Blink so a person can find it" } },
  },
  {
    name: "TemperatureSensor",
    version: 1,
    description: "Measures a temperature",
    icon: "thermometer",
    tags: ["sensor"],
    outs: { temperature: { type: "number", unit: "°C" } },
  },
  {
    name: "AudioSource",
    version: 1,
    description: "Something that produces sound, such as a microphone",
    icon: "microphone",
    tags: ["audio"],
    outs: { audio: "audio" },
  },
  {
    name: "AudioSink",
    version: 1,
    description: "Something that plays sound, such as a speaker",
    icon: "speaker-high",
    tags: ["audio"],
    ins: { audio: "audio" },
  },
  {
    name: "AudioStation",
    version: 1,
    extends: ["AudioSource@1", "AudioSink@1"],
    description: "A microphone and a speaker, such as those of a browser. Sound comes only while somebody holds its button",
    icon: "headset",
    ins: { volume: { type: "number", min: 0, max: 100, unit: "%", default: 100, setting: true } },
    outs: {
      isTalking: { type: "boolean", default: false, persist: false, description: "Somebody holds the button, and the microphone is on" },
      isPlaying: { type: "boolean", default: false, persist: false, description: "Sound can be heard" },
    },
  },
  {
    name: "VideoSource",
    version: 1,
    description: "Something that produces video, such as a camera",
    icon: "video-camera",
    tags: ["video"],
    outs: { video: "video" },
  },
  {
    name: "Collection",
    version: 1,
    description: "A long list that is read in pages",
    icon: "list-bullets",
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
    icon: "circuitry",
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
        description: "Somebody has used, linked, created or approved something",
        data: { by: "string", action: "string", target: "string", detail: { type: "string", default: "" }, through: { type: "string", default: "" }, agent: { type: "string", default: "" } },
      },
    },
  },
  {
    name: "Clients",
    version: 1,
    description: "The clients that may use the hub. Only administrators can see it",
    icon: "devices",
    tags: ["system"],
    outs: {
      clients: {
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
            /** "more": an approved client that wants more than it has. */
            reason: { type: "enum", options: ["new", "no key", "more"] },
            address: "string",
            time: "time",
          },
        },
      },
      mandates: {
        type: "map",
        default: {},
        description: "Objects that go on doing things for somebody, such as flows for whoever deployed them",
        items: {
          type: "struct",
          fields: { client: "string", user: "string", agent: { type: "string", description: "The agent that did it for them" }, time: "time" },
        },
      },
      agents: {
        type: "map",
        default: {},
        description: "Agents that have permissions of their own, instead of those of whoever asks",
        items: { type: "struct", fields: { permissions: PERMISSIONS, time: "time" } },
      },
    },
    calls: {
      endMandate: { description: "The object has no permissions until somebody gives it a new mandate", args: { object: "string" } },
      setAgent: { description: "Give an agent permissions of its own, whoever asks it", args: { agent: "string", permissions: PERMISSIONS } },
      resetAgent: { description: "The agent acts for whoever asks it again", args: { agent: "string" } },
      approve: { args: { id: "string", permissions: PERMISSIONS } },
      refuse: { args: { id: "string" } },
      change: { args: { uid: "string", permissions: PERMISSIONS } },
      remove: { args: { uid: "string" } },
      add: {
        description: "Approve a client in advance. The key must be given to the client",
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
    icon: "puzzle-piece",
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
            error: { type: "string", default: "", description: "Why it could not look" },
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
    name: "Network",
    version: 1,
    description: "Lets other devices at home use MiXion. It needs the permission `admin`",
    icon: "wifi-high",
    tags: ["system"],
    outs: {
      certificate: {
        type: "enum",
        options: ["none", "own", "letsencrypt", "files"],
        default: "none",
        description: "Which certificate is used now. Without one, only this computer can use MiXion",
      },
      names: { type: "list", items: "string", default: [], description: "The addresses and names in MiXion's own certificate" },
      suggested: { type: "list", items: "string", default: [], description: "Those that this computer has now" },
      lost: { type: "list", items: "string", default: [], description: "Addresses that are used, but that this computer no longer has" },
      needsRestart: { type: "boolean", default: false, description: "Something was changed, which is used after a restart" },
    },
    calls: {
      allow: {
        description: "Make MiXion's own certificate for these addresses and names. It is used after a restart",
        args: {
          names: { type: "list", items: "string" },
          isNew: { type: "boolean", default: false, description: "Also make a new file, which must be installed on all devices again" },
        },
        result: {
          outside: { type: "list", items: "string", description: "Names that the installed file is not for. If there are any, nothing was made" },
        },
      },
      close: { description: "Let only this computer use MiXion, after a restart. The file on other devices still works if they are let in again" },
    },
  },
  {
    name: "Flow",
    version: 1,
    description: "Nodes and links that together do a job",
    icon: "flow-arrow",
    // An agent may not use one as an ordinary object, since a flow can do everything.
    tags: ["system"],
    ins: {
      draft: { ...FLOW, edit: true, default: { nodes: {}, links: {}, layout: {} } },
      autostart: { type: "boolean", edit: true, default: true },
      folder: { type: "string", edit: true, default: "", maxLength: 200, description: 'Where it is in the list of flows, such as "Light/Hall"' },
    },
    outs: {
      active: FLOW,
      deployedBy: { type: "struct", fields: { client: "string", user: { type: "string", default: "" }, agent: { type: "string", default: "" } } },
      hasMandate: {
        type: "boolean",
        default: false,
        description: "It has the permissions of whoever deployed it. Otherwise it was deployed by an older version, and has those of the flow server",
      },
      status: { type: "enum", options: ["stopped", "starting", "running", "error"], persist: false },
      errors: {
        type: "map",
        items: "string",
        persist: false,
        description: 'By place, such as "nodes.lamp", or "draft.links.l1" if it prevents a deploy',
      },
    },
    calls: {
      deploy: { edit: true, description: "Check the draft, and run it instead of the active flow" },
      start: {},
      stop: {},
      rename: { detail: true, edit: true, args: { name: "string" } },
      changeDraft: {
        detail: true,
        edit: true,
        description: "Give the draft other nodes and links, if it still has those in `from`. New nodes get a place. The result tells what prevents a deploy",
        args: { from: FLOW, to: FLOW },
        result: { errors: { type: "map", items: "string" } },
      },
      deployDraft: {
        detail: true,
        edit: true,
        description: "Deploy, if the draft still is what somebody has seen and agreed to",
        args: { draft: FLOW },
      },
    },
  },
  {
    name: "Recorder",
    version: 1,
    description: "Stores the history of selected ports",
    icon: "pulse",
    tags: ["system"],
    ins: {
      rules: {
        type: "map",
        edit: true,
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
            error: { type: "string", default: "" },
            createdBy: { type: "struct", fields: { client: "string", user: { type: "string", default: "" } } },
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
    icon: "brain",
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
            thinking: {
              type: "list",
              items: "string",
              default: [],
              description:
                "How much it can be told to think: off, on, minimal, low, medium, high, xhigh or max. Empty if that cannot be chosen",
            },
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
      error: { type: "string", default: "", description: "Why it does not work" },
      warning: { type: "string", default: "", description: "What people should know although it works, such as why it is slow" },
      needsToken: { type: "boolean", default: false, description: "Requests must have a token from the call `token`" },
    },
    calls: {
      token: {
        description: "A token for requests, if it needs one. It works until it has not been used for an hour",
        result: { token: "string" },
      },
      prepare: {
        description:
          "Make it ready for a question, and start it if that is needed. If it is not ready after a while, call it again",
        result: { isReady: "boolean" },
      },
    },
  },
  {
    name: "AudioModel",
    version: 1,
    description: "A model that works with speech, such as one that turns it into text. If there are several, the one with the highest priority that works is used",
    icon: "waveform",
    tags: ["ai"],
    ins: {
      priority: { type: "integer", min: 0, max: 100, default: 50, description: "The highest is used first" },
      mode: {
        type: "enum",
        options: ["off", "auto", "on"],
        default: "auto",
        description: "With `auto`, it starts when it is needed, and stops when it has not been used for a while",
      },
      stopAfter: { type: "number", min: 0, max: 10080, unit: "min", default: 30, description: "With `auto`. With 0, it goes on" },
    },
    outs: {
      status: {
        type: "enum",
        options: ["missing", "installing", "stopped", "starting", "ready", "error"],
        default: "stopped",
        persist: false,
        description: "Missing is something that must be installed first",
      },
      error: { type: "string", default: "", persist: false, description: "Why it does not work" },
      progress: { type: "string", default: "", persist: false, detail: true, description: "What is being installed" },
      needs: { type: "string", default: "", persist: false, detail: true, description: "What `install` would get, and from where" },
      runsOn: { type: "enum", options: ["processor", "graphics"], default: "processor", persist: false },
      url: { type: "string", default: "", persist: false, detail: true, description: "Where programs on the same machine can reach it" },
    },
    calls: {
      prepare: {
        detail: true,
        description: "Start it if that is needed. If it is not ready after a while, call it again",
        result: { isReady: "boolean" },
      },
      token: { detail: true, description: "What requests to its address must have", result: { token: "string" } },
      install: { detail: true, description: "Get what it needs from the internet. The out `progress` tells how it goes" },
    },
  },
  {
    name: "SpeechToTextModel",
    version: 1,
    extends: "AudioModel@1",
    description: "A model that turns speech into text",
    icon: "ear",
  },
  {
    name: "NoiseSuppressionModel",
    version: 1,
    extends: "AudioModel@1",
    description: "A model that removes noise from speech, such as from the sample of a voice",
    icon: "broom",
  },
  {
    name: "TextToSpeechModel",
    version: 1,
    extends: "AudioModel@1",
    description: "A model that turns text into speech, with a voice like that in a short sample",
    icon: "chat-text",
    outs: {
      settings: {
        type: "map",
        items: "any",
        default: {},
        persist: false,
        detail: true,
        description: "What can be set for it in each voice, with the type of each",
      },
    },
  },
  {
    name: "Voice",
    version: 1,
    description: "How a voice sounds, for all models that turn text into speech. It is made from a short sample",
    icon: "user-sound",
    tags: ["ai"],
    outs: {
      text: { type: "string", default: "", description: "What is said in the sample" },
      seconds: { type: "number", unit: "s", default: 0, description: "How long the sample is" },
      sample: { type: "string", default: "", detail: true, description: "Is another one when the sound or the text is" },
      settings: {
        type: "map",
        items: { type: "map", items: "any" },
        default: {},
        detail: true,
        description: "For each model, by the id of its object",
      },
    },
    calls: {
      save: {
        detail: true,
        args: { text: "string", settings: { type: "map", items: { type: "map", items: "any" } } },
      },
      listen: { detail: true, description: "The sample, as a WAV file in base64", result: { wav: "string" } },
      rename: { detail: true, args: { name: "string" } },
      remove: { detail: true, description: "Move it to the trash, which is a folder where its owner keeps its files" },
    },
  },
  {
    name: "Voices",
    version: 1,
    description: "Makes voices, and knows which one is used if nothing else is chosen",
    icon: "users-three",
    tags: ["ai", "system"],
    ins: {
      voice: { type: "ref", of: "Voice@1", description: "The usual voice. Without one, each model has its own" },
      divide: {
        type: "enum",
        options: ["sentences", "first", "all"],
        default: "sentences",
        description: "What is usually said in one go: each sentence, the first one and then the rest together, or everything",
      },
    },
    calls: {
      create: {
        args: {
          name: "string",
          text: { type: "string", description: "Exactly what is said in the sample" },
          wav: { type: "string", description: "A WAV file in base64, with 3 to 12 seconds of somebody who speaks whole sentences" },
        },
        result: { object: "string" },
      },
      clean: {
        detail: true,
        description: "Removes noise from at most 10 seconds of a recording, with the best model that can",
        args: { wav: { type: "string", description: "A WAV file in base64" } },
        result: { wav: { type: "string", description: "With one channel" }, by: { type: "string", description: "The name of the model" } },
      },
    },
  },
  {
    name: "SpeechToText",
    version: 1,
    description: "Writes what somebody says. The sound must tell where the speech starts and ends, as a button that is held does",
    icon: "ear",
    tags: ["ai", "audio"],
    ins: {
      audio: "audio",
      model: { type: "ref", of: "SpeechToTextModel@1", setting: true, description: "Without one, the one with the highest priority" },
    },
    outs: {
      text: { type: "string", default: "", description: "What was said last" },
      status: { type: "enum", options: ["idle", "listening", "working"], default: "idle", persist: false },
      error: { type: "string", default: "", persist: false, detail: true },
      usedModel: { type: "string", default: "", detail: true, description: "The name of the model that wrote the latest text" },
      delay: { type: "number", default: 0, unit: "s", detail: true, description: "From the end of the latest speech until its text" },
    },
    events: {
      speechStarted: { description: "Somebody begins to speak. Link it to `stop` of what speaks, so that it can be interrupted" },
      transcribed: { data: { text: "string" } },
    },
  },
  {
    name: "TextToSpeech",
    version: 1,
    description: "Reads text aloud. It begins with the first sentence, while the rest is still being written",
    icon: "chat-text",
    tags: ["ai", "audio"],
    ins: {
      text: { type: "text", description: "Such as `writing` of a conversation" },
      voice: { type: "ref", of: "Voice@1", setting: true, description: "Without one, the usual voice" },
      model: { type: "ref", of: "TextToSpeechModel@1", setting: true, description: "Without one, the one with the highest priority" },
      divide: {
        type: "enum",
        options: ["usual", "sentences", "first", "all"],
        default: "usual",
        setting: true,
        description: "What is said in one go: each sentence, the first one and then the rest together, or everything when it has been written",
      },
    },
    outs: {
      audio: { type: "audio", description: "It works only while somebody receives this" },
      status: { type: "enum", options: ["idle", "working", "speaking"], default: "idle", persist: false },
      error: { type: "string", default: "", persist: false, detail: true },
      usedModel: { type: "string", default: "", detail: true, description: "The name of the model that spoke last" },
      delay: { type: "number", default: 0, unit: "s", detail: true, description: "From the first text until the first sound" },
    },
    events: { finished: { description: "It has said everything, or was stopped" } },
    calls: {
      say: { args: { text: "string" } },
      stop: { description: "Be silent at once, and forget the rest of this text" },
    },
  },
  {
    name: "Functions",
    version: 1,
    description: "Function blocks and scripts, with their code. They need the permission `code`",
    icon: "function",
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
      try: {
        description: "Run the code of a function once with these values, without saving it",
        args: { ...CODE, values: { type: "map", items: "any", default: {} } },
        result: { outs: { type: "map", items: "any" } },
      },
    },
  },
  {
    name: "Flows",
    version: 1,
    description: "What flows can be made of, for programs that make them",
    icon: "flow-arrow",
    tags: ["system"],
    outs: {
      nodeTypes: {
        type: "list",
        default: [],
        persist: false,
        description: "The types that a node can create now, also older versions",
        items: { type: "struct", fields: { type: "string", label: "string", category: "string" } },
      },
    },
    calls: {
      make: {
        edit: true,
        description: "Make a flow with this draft. Nodes without a place get one. The result tells what prevents a deploy",
        args: { name: "string", draft: FLOW },
        result: { flow: "string", errors: { type: "map", items: "string" } },
      },
    },
  },
  {
    name: "SharedValues",
    version: 1,
    description: "Makes values that all flows can use, such as \"Somebody is home\"",
    icon: "share-network",
    calls: {
      make: {
        edit: true,
        description: "Make a shared value. Remove it as any other object",
        args: {
          name: { type: "string", description: 'Such as "Somebody is home"' },
          kind: { type: "enum", options: ["boolean", "number", "string", "color", "choice"], description: "A boolean is on or off" },
          options: { type: "list", items: "string", default: [], description: "What can be chosen, for a choice. It begins with the first" },
          unit: { type: "string", default: "", description: 'For a number, such as "°C"' },
          range: { type: "list", items: "number", default: [], description: "For a number: the lowest and the highest, or nothing" },
          description: { type: "string", default: "", description: "What it is for" },
        },
        result: { object: "string" },
      },
    },
  },
  {
    name: "Dashboard",
    version: 1,
    description: "A page with tiles that show and set things",
    icon: "squares-four",
    ins: { content: { ...DASHBOARD, setting: true, edit: true, default: {} } },
    calls: {
      rename: { detail: true, edit: true, args: { name: "string" } },
      press: { detail: true, description: "Press a button that a flow decides about", args: { button: { type: "string", description: 'Its event, such as "goodNight"' } } },
    },
  },
  {
    name: "Dashboards",
    version: 1,
    description: "Works out the tiles of dashboards, for programs that make them",
    icon: "squares-four",
    tags: ["system"],
    calls: {
      arrange: {
        edit: true,
        description: "What a dashboard would be with these changes. It changes nothing",
        args: {
          content: DASHBOARD,
          tiles: {
            type: "map",
            description: "By id: new tiles, and changes to others. What is left out stays as it is",
            items: {
              type: "struct",
              fields: {
                object: { type: "string", default: "", description: "Shows it with the tile that fits it" },
                port: { type: "string", default: "", description: 'Only this out of it, such as "temperature"' },
                graph: { type: "list", items: "string", default: [], description: 'Lines, such as "garden/sensor#outs.temperature"' },
                hours: { type: "number", default: 0, description: "How far back a graph begins" },
                forFlows: { type: "enum", options: ["none", "button", "text"], default: "none", description: "What a flow decides" },
                name: { type: "string", default: "" },
                at: { type: "list", items: "integer", default: [], description: "Column and row" },
                size: { type: "list", items: "integer", default: [], description: "Width and height, in cells" },
              },
            },
          },
          remove: { type: "list", items: "string", default: [], description: "The ids of tiles" },
        },
        result: { content: DASHBOARD },
      },
    },
  },
  {
    name: "Scenes",
    version: 1,
    description: 'How a group of things should be, such as "Evening" for the lamps in the kitchen',
    icon: "palette",
    ins: {
      brightness: {
        type: "number",
        min: 0,
        max: 100,
        unit: "%",
        default: 100,
        control: true,
        label: "Brightness",
        description: "For all lamps that are on in the scene, in percent of what it says. 0 turns them off",
      },
      colorTemperature: {
        type: "integer",
        min: 1000,
        max: 12_000,
        unit: "K",
        control: true,
        label: "Colour temperature",
        description: "For all lamps that have it. Not set means as in the scene",
      },
      showMembers: { type: "boolean", default: false, setting: true, edit: true, label: "Show each device in the tile" },
    },
    outs: {
      scene: { type: "string", default: "", description: "The scene that was chosen last" },
      isChanged: { type: "boolean", default: false, description: "A slider has been moved, or a member changed by itself, since the scene was chosen" },
      scenes: { type: "list", items: "string", default: [], description: "The names of the scenes" },
      members: { type: "list", items: "string", default: [], description: "The ids of what belongs to the group" },
      values: {
        type: "map",
        items: { type: "map", items: { type: "map", items: "any" } },
        default: {},
        detail: true,
        description: "What each scene says, by scene, object and in",
      },
      base: {
        type: "map",
        items: { type: "map", items: "any" },
        default: {},
        detail: true,
        description: "What the sliders begin from, by object and in",
      },
    },
    calls: {
      choose: { description: "Use a scene. The sliders begin again", args: { scene: { type: "string", description: "Its name" } } },
      save: { edit: true, description: "Make a scene from how everything is now, or replace it", args: { scene: { type: "string", description: "Its name" } } },
      forget: { detail: true, edit: true, description: "Remove a scene", args: { scene: "string" } },
      adjusted: {
        detail: true,
        description: "Tell that somebody has changed one member by itself, so that the sliders go on from there. It sets nothing",
        args: {
          object: { type: "string", description: "The id of the member" },
          values: { type: "map", items: "any", description: "How it is now, by the name of the in" },
        },
      },
      rename: { detail: true, edit: true, args: { name: "string" } },
    },
  },
  {
    name: "ScenesMaker",
    version: 1,
    description: "Makes groups with scenes, and decides what belongs to them",
    icon: "palette",
    // Whoever uses it can put any object into a group, and use it that way.
    tags: ["system"],
    calls: {
      make: {
        edit: true,
        description: "Make a group",
        args: { name: "string", members: { type: "list", items: "string", default: [], description: "The ids of objects" } },
        result: { object: "string" },
      },
      setMembers: { edit: true, description: "Decide what belongs to a group", args: { object: "string", members: { type: "list", items: "string" } } },
      remove: { edit: true, description: "Remove a group and its scenes", args: { object: "string" } },
    },
  },
  {
    name: "Harness",
    version: 1,
    description: "A program that runs conversations with AI models",
    icon: "terminal-window",
    tags: ["ai"],
    outs: {
      sessionType: { type: "string", description: "The type of its conversations, which is created to start one" },
      usesTools: { type: "boolean", default: false, description: "Its agents can use other objects, and perhaps files and commands" },
    },
  },
  {
    name: "Agent",
    version: 1,
    description: "How an AI model should behave, for any number of conversations. It does nothing by itself",
    icon: "robot",
    tags: ["ai"],
    ins: {
      harness: { type: "ref", of: "Harness@1", setting: true, edit: true, description: "Without one, the first that fits" },
      languageModel: { ...MODEL, setting: true, edit: true },
      instructions: { type: "string", default: "", setting: true, edit: true, description: "What it is, and how it should answer" },
      thinking: {
        type: "string",
        default: "",
        setting: true,
        edit: true,
        description: "How much the model thinks first, such as `low`. Without one, as the model usually does",
      },
      readAloud: {
        type: "enum",
        options: ["spoken", "always", "never"],
        default: "spoken",
        setting: true,
        edit: true,
        description: "Which answers Chat reads aloud: those to what somebody has said, all of them, or none",
      },
      accessRules: { ...RULES, default: {}, setting: true, edit: true, description: "What it may do with other objects. Nothing from the start" },
      ownTools: {
        type: "enum",
        options: ["off", "ask"],
        default: "ask",
        setting: true,
        edit: true,
        description: "Files and commands on the machine, if its harness can use them",
      },
      flows: {
        type: "enum",
        options: ["off", "read", "draft"],
        default: "off",
        setting: true,
        edit: true,
        description: "Whether it can see flows, and make drafts of them. A person is asked before one is deployed",
      },
      folder: { type: "string", default: "", setting: true, edit: true, description: "Where it works with files. Without one, it gets its own" },
      skills: {
        type: "list",
        items: { type: "ref", of: "Skill@1" },
        default: [],
        setting: true,
        edit: true,
        description: "What it can read about when it needs it",
      },
    },
    outs: {
      agent: { type: "ref", of: "Agent@1", description: "Itself, to link to a conversation" },
      isTrusted: {
        type: "boolean",
        default: false,
        detail: true,
        description: "It does not ask before it uses files and commands",
      },
    },
    calls: {
      rename: { detail: true, edit: true, args: { name: "string" } },
      trust: {
        detail: true,
        edit: true,
        description: "Let it use files and commands without asking. This needs the permission `system`",
        args: { isTrusted: "boolean" },
      },
    },
  },
  {
    name: "Instructions",
    version: 1,
    description: "A text that tells AI agents how to behave. It is a file, and any number of agents can be linked to it",
    icon: "note-pencil",
    tags: ["ai"],
    outs: FILE_OUTS,
    calls: FILE_CALLS,
  },
  {
    name: "Skill",
    version: 1,
    description: "Something that AI agents read when they need it. It is a folder with the file SKILL.md",
    icon: "book-open",
    tags: ["ai"],
    outs: {
      description: { type: "string", default: "", description: "When an agent should use it" },
      folder: { type: "string", default: "", detail: true, description: "Where it is, with the other files that it uses" },
      error: { type: "string", default: "", description: "Why agents cannot use it" },
      ...FILE_OUTS,
    },
    calls: FILE_CALLS,
  },
  {
    name: "AgentFiles",
    version: 1,
    description: "Makes instructions and skills that AI agents can share",
    icon: "folder-open",
    tags: ["ai"],
    calls: {
      createInstructions: {
        args: { name: "string", text: "string" },
        result: { object: "string" },
      },
      createSkill: {
        description: "This needs the permission `code`",
        args: {
          name: "string",
          description: { type: "string", description: "When an agent should use it" },
          text: { type: "string", description: "What it should do then" },
        },
        result: { object: "string" },
      },
    },
  },
  {
    name: "McpClient",
    version: 1,
    description: "A program outside MiXion with an AI agent that may use objects here, such as Claude Code",
    icon: "plugs-connected",
    tags: ["ai"],
    ins: {
      accessRules: {
        ...RULES,
        default: { all: { access: "read" } },
        setting: true,
        description: "What it may do with objects. It may only read from the start",
      },
    },
    outs: {
      url: { type: "string", default: "", detail: true, description: "The address that the program connects to" },
      hasToken: { type: "boolean", default: false, description: "It can connect with the token that was made last" },
      program: { type: "string", default: "", description: "What the program calls itself" },
      lastUsed: { type: "time" },
      requests: REQUESTS,
      uses: {
        type: "map",
        default: {},
        detail: true,
        description: "The latest that it has done. Their names are in the order that they came",
        items: {
          type: "struct",
          fields: {
            title: "string",
            time: "time",
            isChange: { type: "boolean", default: false, description: "It was not only to read something" },
            input: { type: "string", default: "" },
            output: { type: "string", default: "" },
            state: { type: "enum", options: ["running", "done", "failed"] },
          },
        },
      },
    },
    calls: {
      newToken: {
        detail: true,
        description: "Make the token that the program must have. It is told only once, and the one before stops working",
        result: { token: "string" },
      },
      reply: REPLY,
      rename: { detail: true, args: { name: "string" } },
    },
  },
  {
    name: "Session",
    version: 1,
    description: "One conversation with an agent",
    icon: "chat-circle",
    tags: ["ai"],
    ins: {
      agent: { type: "ref", of: "Agent@1" },
      keep: { type: "boolean", default: false, setting: true, description: "Never remove it by itself" },
      startedBy: { ...STARTED_BY, setting: true },
      thinking: { type: "string", default: "", setting: true, description: "How much the model thinks first. Without one, as its agent says" },
      readAloud: { ...READ_ALOUD, setting: true },
    },
    outs: {
      state: {
        type: "enum",
        options: ["idle", "loading", "working", "waiting", "failed"],
        default: "idle",
        description: "Loading is waiting for the model server to start, and waiting is for a person",
      },
      problem: { type: "string", default: "", detail: true, description: "Why it failed" },
      answer: { type: "string", default: "", description: "The latest complete answer" },
      writing: {
        type: "text",
        description: "The text of the answers while they are written, such as for a voice. It starts anew after each tool",
      },
      messages: {
        type: "map",
        default: {},
        detail: true,
        description: "The latest messages. Their names are in the order that they came",
        items: {
          type: "struct",
          fields: {
            role: { type: "enum", options: ["user", "assistant", "tool"] },
            text: { type: "string", default: "" },
            thinking: { type: "string", default: "", description: "What the model thought before it answered" },
            time: "time",
            isStopped: { type: "boolean", default: false, description: "It ended before it was complete" },
            pictures: { type: "list", items: "string", default: [], description: "What was sent with it, by names for the call `picture`" },
          },
        },
      },
      uses: {
        type: "map",
        default: {},
        detail: true,
        description: "What the messages with the role `tool` did, by the names of the messages",
        items: {
          type: "struct",
          fields: {
            input: { type: "string", default: "" },
            output: { type: "string", default: "" },
            state: { type: "enum", options: ["running", "done", "failed"] },
          },
        },
      },
      requests: REQUESTS,
      queued: { type: "list", items: "string", default: [], detail: true, description: "Questions that wait for their turn" },
      queuedPictures: {
        type: "list",
        items: { type: "list", items: "string" },
        default: [],
        detail: true,
        description: "The pictures of each question in `queued`",
      },
      definition: {
        type: "struct",
        detail: true,
        description: "What it got from its agent. It is kept when the agent is changed",
        fields: {
          name: "string",
          harness: { type: "string", default: "" },
          model: MODEL,
          instructions: { type: "string", default: "" },
          thinking: { type: "string", default: "" },
        },
      },
      outdated: { type: "boolean", default: false, persist: false, detail: true, description: "Its agent has been changed since" },
      lastUsed: { type: "time", detail: true },
      usage: {
        type: "struct",
        detail: true,
        description: "In tokens, for the whole conversation",
        default: { input: 0, output: 0 },
        fields: { input: "integer", output: "integer" },
      },
      speed: { type: "number", default: 0, detail: true, unit: "tokens/s", description: "Of the latest complete answer. 0 if not known" },
    },
    events: {
      piece: {
        detail: true,
        description: "A part of an answer, while it is being written",
        data: {
          message: "string",
          part: { type: "enum", options: ["text", "thinking"] },
          at: { type: "integer", description: "Where in the text it belongs" },
          text: "string",
        },
      },
      answered: { data: { text: "string" } },
    },
    calls: {
      send: {
        description: "Ask something. It waits for its turn if an answer is being written",
        args: { text: "string", pictures: PICTURES },
      },
      picture: {
        detail: true,
        description: "A picture that was sent with a message",
        args: { name: "string" },
        result: { type: "string", data: { type: "string", description: "In base64" } },
      },
      reply: REPLY,
      stop: { detail: true, description: "Stop the answer, and forget the questions that wait" },
      retry: { detail: true, description: "Ask the latest question again" },
      update: { detail: true, description: "Go on with the agent as it is now" },
      rename: { detail: true, args: { name: "string" } },
    },
  },
  {
    name: "AskAgent",
    version: 1,
    description: "Asks an agent, with a new conversation for each question. Questions wait for each other, so none is lost",
    icon: "question",
    tags: ["ai"],
    ins: {
      agent: { type: "ref", of: "Agent@1" },
    },
    outs: {
      answer: { type: "string", default: "", description: "The latest answer" },
      error: { type: "string", default: "", detail: true, description: "Why the latest question got no answer, or still waits" },
      queued: {
        type: "list",
        default: [],
        detail: true,
        description: "The question that is being answered, and those that wait",
        items: {
          type: "struct",
          fields: {
            text: "string",
            session: { type: "string", default: "", description: "Its conversation, if that has begun" },
            client: { type: "string", default: "", description: "Who asked" },
            maySystem: { type: "boolean", default: false, description: "Whoever asked has the permission `system`" },
          },
        },
      },
    },
    events: {
      answered: {
        description: "`text` is the answer",
        data: { question: "string", text: "string", session: "string" },
      },
    },
    calls: {
      ask: { args: { text: "string" } },
    },
  },
  {
    name: "Tool",
    version: 1,
    description: "Something that AI agents can do, with a name and a description of its own",
    icon: "wrench",
    tags: ["ai"],
    ins: {
      name: { type: "string", default: "", maxLength: 50, setting: true, description: "Without one, its own name is used" },
      description: {
        type: "string",
        default: "",
        setting: true,
        description: "What it does, when an agent should use it, and what the agent should write to it",
      },
      seconds: { type: "number", min: 1, max: 3600, unit: "s", default: 60, setting: true, description: "How long it may take" },
    },
    events: {
      finished: {
        detail: true,
        description: "A use of it is over",
        data: {
          use: "string",
          text: { type: "string", default: "" },
          error: { type: "string", default: "", description: "Empty if it worked" },
        },
      },
    },
    calls: {
      use: {
        detail: true,
        description: "It returns at once. The event `finished` with the same `use` has the result",
        args: { text: { type: "string", default: "" } },
        result: { use: "string" },
      },
    },
  },
  {
    name: "SessionManager",
    version: 1,
    description: "Starts conversations, lists them, and removes the old ones",
    icon: "stack",
    tags: ["ai", "system"],
    ins: {
      keepDays: {
        type: "integer",
        edit: true,
        min: 0,
        max: 36500,
        unit: "days",
        default: 30,
        description: "How long after its last use a conversation is kept. With 0, for ever",
      },
      rules: {
        type: "map",
        edit: true,
        default: {},
        description: "Other times for some of them. If several fit, the longest is used",
        items: {
          type: "struct",
          fields: {
            select: { ...SELECT_SESSIONS, default: {} },
            keepDays: { type: "integer", min: 0, max: 36500, unit: "days" },
            keepLast: {
              type: "integer",
              min: 0,
              max: 1000,
              default: 0,
              description: "Always keep this many of the newest from each node or agent",
            },
          },
        },
      },
    },
    outs: {
      sessions: {
        type: "map",
        default: {},
        persist: false,
        items: {
          type: "struct",
          fields: {
            title: "string",
            agent: { type: "string", default: "" },
            agentName: { type: "string", default: "" },
            provider: { type: "string", default: "" },
            model: { type: "string", default: "" },
            harness: { type: "string", default: "" },
            node: { type: "string", default: "" },
            state: { type: "string", default: "" },
            lastUsed: { type: "time", default: 0 },
            keep: { type: "boolean", default: false },
          },
        },
      },
    },
    events: {
      started: { data: { session: "string" } },
      finished: { data: { session: "string", text: "string" } },
      needsPerson: { description: "A conversation or an MCP client waits for an answer to a request", data: { session: "string", title: "string" } },
    },
    calls: {
      start: {
        description: "Start a conversation, with a first question",
        args: {
          agent: "string",
          text: "string",
          pictures: PICTURES,
          thinking: { type: "string", default: "", description: "As the in of the conversation" },
          readAloud: READ_ALOUD,
        },
        result: { session: "string" },
      },
      remove: {
        description: "Remove all conversations that fit, except those that are kept or being used",
        args: {
          select: SELECT_SESSIONS,
          unusedDays: { type: "integer", min: 0, default: 0, description: "Only those not used for this long" },
          isTrial: { type: "boolean", default: false, description: "Only tell how many it would remove" },
        },
        result: { count: "integer" },
      },
      cleanUp: { description: "Remove the old ones now", result: { count: "integer" } },
    },
  },
] as const satisfies readonly TypeDef[];
