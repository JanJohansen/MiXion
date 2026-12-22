// The standard types. Their names are reserved (DESIGN 4.5).
//
// Changing one of these affects every client, so types are added when a step in the plan
// needs them.

import { MOST_CALL_SECONDS, type TypeDef } from "./types";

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
          from: { type: "string", description: 'A node and its output, event or call output, such as "motion.active"' },
          to: { type: "string", description: 'A node and its input or call, such as "delay.input"' },
          exclusive: { type: "boolean", default: false },
        },
      },
    },
    layout: { type: "map", default: {}, items: { type: "list", items: "number" } },
  },
} as const;

/** What a function consists of. The ports are written as in a type. */
const CODE = {
  ins: { type: "map", items: "any", description: "The inputs, by name, each written as in a type definition" },
  outs: { type: "map", items: "any", description: "The outputs, by name, each written as in a type definition" },
  code: { type: "string", description: "The body of the function or the script, in TypeScript" },
  icon: { type: "string", default: "", description: "The name of an icon. Without one, a new version has that of the version before" },
} as const;
const SCRIPT = {
  ...CODE,
  events: { type: "map", items: "any", default: {}, description: "The events, by name, each written as in a type definition" },
  calls: { type: "map", items: "any", default: {}, description: "The calls, by name, each written as in a type definition" },
  callers: { type: "map", items: "any", default: {}, description: "The call outputs, by name, each written as in a type definition" },
} as const;

const RENAME = {
  detail: true,
  description: "Give the object another name",
  args: { name: { type: "string", description: "The new name" } },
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
  args: {
    request: { type: "string", description: "The key of the request in the output `requests`" },
    answer: { type: "string", default: "", description: "One of the options of the request, or any text if the request has no options" },
  },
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
    args: {
      text: { type: "string", description: "The whole new text of the file" },
      version: { type: "string", default: "", description: "The output `version` when the text was read. Without one, the text is always replaced" },
    },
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

/** The choice of one session. */
const READ_ALOUD = {
  type: "enum",
  options: ["agent", "always", "never"],
  default: "agent",
  description: "Whether Chat reads its answers aloud, or does as its agent says",
} as const;

/** What started a session. The node is empty if it was a person. */
const STARTED_BY = {
  type: "struct",
  fields: {
    client: { type: "string", default: "" },
    user: { type: "string", default: "" },
    node: { type: "string", default: "", description: "The node of the flow that started it" },
  },
} as const;

/** Chooses sessions. Everything that is given must fit, and what is empty fits everything. */
const SELECT_SESSIONS = {
  type: "struct",
  fields: {
    startedBy: { type: "string", default: "", description: '"person" or "flow"' },
    node: { type: "string", default: "" },
    agent: { type: "string", default: "" },
    model: { type: "string", default: "", description: "The name of a model, or the id of its provider" },
    harnessType: { type: "string", default: "", description: 'Such as "pi.Harness"' },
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
    ins: { on: { type: "boolean", description: "Whether the object should be on" } },
    outs: { on: { type: "boolean", description: "Whether the object is on" } },
    calls: { toggle: { description: "Switch it on if it is off, and off if it is on" } },
  },
  {
    name: "Lamp",
    version: 1,
    extends: "Switchable@1",
    description: "A light with adjustable brightness",
    icon: "lightbulb",
    tags: ["light"],
    ins: { brightness: { type: "number", min: 0, max: 100, unit: "%", default: 100, description: "The brightness that the lamp should have while it is on" } },
    outs: { brightness: { type: "number", min: 0, max: 100, unit: "%", description: "0 while the lamp is off" } },
    events: {
      overheated: {
        description: "The lamp has become too hot",
        data: { temperature: { type: "number", unit: "°C", description: "The temperature of the lamp" } },
      },
    },
    calls: { identify: { description: "Blink so a person can find it" } },
  },
  {
    name: "TemperatureSensor",
    version: 1,
    description: "Measures a temperature",
    icon: "thermometer",
    tags: ["sensor"],
    outs: { temperature: { type: "number", unit: "°C", description: "The temperature that was measured last" } },
  },
  {
    name: "AudioSource",
    version: 1,
    description: "Something that produces audio, such as a microphone",
    icon: "microphone",
    tags: ["audio"],
    outs: { audio: { type: "audio", description: "The audio that the source produces" } },
  },
  {
    name: "AudioSink",
    version: 1,
    description: "Something that plays audio, such as a speaker",
    icon: "speaker-high",
    tags: ["audio"],
    ins: { audio: { type: "audio", description: "The audio to play" } },
  },
  {
    name: "AudioStation",
    version: 1,
    extends: ["AudioSource@1", "AudioSink@1"],
    description: "A microphone and a speaker, such as those of a browser. Audio comes only while somebody holds its button",
    icon: "headset",
    ins: { volume: { type: "number", min: 0, max: 100, unit: "%", default: 100, setting: true, description: "How loud the speaker plays" } },
    outs: {
      isTalking: { type: "boolean", default: false, persist: false, description: "Somebody holds the button, and the microphone is on" },
      isPlaying: { type: "boolean", default: false, persist: false, description: "Audio can be heard" },
    },
  },
  {
    name: "VideoSource",
    version: 1,
    description: "Something that produces video, such as a camera",
    icon: "video-camera",
    tags: ["video"],
    outs: { video: { type: "video", description: "The video that the source produces" } },
  },
  {
    name: "Collection",
    version: 1,
    description: "A long list that is read in pages",
    icon: "list-bullets",
    outs: {
      count: { type: "integer", description: "How many entries the collection has" },
      revision: { type: "integer", description: "Another number each time that the content has changed" },
      live: { type: "boolean", default: false, description: "Whether the owner can send changes to a page that has been read" },
    },
    calls: {
      query: {
        description: "Read one page of the entries",
        args: {
          search: { type: "string", default: "", description: "Only entries that match this text. Empty for all entries" },
          sort: { type: "string", default: "", description: "The field to sort by. Empty for the usual order" },
          cursor: { type: "string", default: "", description: "Where the page begins: `next` from the page before. Empty for the first page" },
          limit: { type: "integer", min: 1, max: 200, default: 50, description: "The largest number of entries in the page" },
        },
        result: {
          items: { type: "list", items: "any", description: "The entries of the page" },
          next: { type: "string", description: "The cursor of the next page. Empty on the last page" },
        },
      },
      get: {
        description: "Read one entry",
        args: { id: { type: "string", description: "The id of the entry" } },
        result: { item: { type: "any", description: "The entry" } },
      },
    },
  },
  {
    name: "Hub",
    version: 1,
    description: "The hub itself",
    icon: "circuitry",
    tags: ["system"],
    outs: {
      version: { type: "string", description: "The version of the hub" },
      started: { type: "time", description: "When the hub was started" },
      clients: {
        type: "map",
        description: "The clients that are connected now, by their ids",
        items: { type: "struct", fields: { name: "string", since: "time" } },
      },
      objects: { type: "integer", description: "How many objects the hub has" },
      links: { type: "integer", description: "How many links the hub has" },
      traffic: {
        type: "struct",
        description: "How many messages the hub receives and sends",
        fields: {
          received: { type: "number", unit: "messages/s" },
          sent: { type: "number", unit: "messages/s" },
        },
      },
      warnings: {
        type: "list",
        description: "The latest warnings of the hub",
        items: { type: "struct", fields: { time: "time", text: "string" } },
      },
    },
    events: {
      audit: {
        description: "Somebody has used, linked, created or approved something",
        data: {
          by: { type: "string", description: "The user or the client that did it" },
          action: { type: "string", description: "What was done, such as `set`, `call` or `link`" },
          target: { type: "string", description: "The id of the object, the port or the client that it was done to" },
          detail: { type: "string", default: "", description: "More about the action, such as the source of a link" },
          through: { type: "string", default: "", description: "The client that acted for the user or the client in `by`. Empty if there was none" },
          agent: { type: "string", default: "", description: "The agent that acted with permissions of its own. Empty if there was none" },
        },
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
        description: "The clients that are approved, by their ids",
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
        description: "The requests that wait for approval, by the ids of the requests",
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
      endMandate: { description: "The object has no permissions until somebody gives it a new mandate", args: { object: { type: "string", description: "The id of the object that has the mandate" } } },
      setAgent: { description: "Give an agent permissions of its own, whoever asks it", args: { agent: { type: "string", description: "The id of the agent" }, permissions: { ...PERMISSIONS, description: "All permissions that the agent gets" } } },
      resetAgent: { description: "The agent acts for whoever asks it again", args: { agent: { type: "string", description: "The id of the agent" } } },
      approve: {
        description: "Let a client that waits use the hub",
        args: { id: { type: "string", description: "The id of the request" }, permissions: { ...PERMISSIONS, description: "All permissions that the client gets" } },
      },
      refuse: { description: "Refuse a client that waits. It is not listed again for an hour", args: { id: { type: "string", description: "The id of the request" } } },
      change: {
        description: "Replace the permissions of an approved client",
        args: { uid: { type: "string", description: "The id of the client" }, permissions: { ...PERMISSIONS, description: "All permissions that the client has from now on" } },
      },
      remove: { description: "Remove an approved client. The links that it made stop working", args: { uid: { type: "string", description: "The id of the client" } } },
      add: {
        description: "Approve a client in advance. The key must be given to the client",
        args: {
          uid: { type: "string", description: "The id that the client will connect with" },
          name: { type: "string", description: "The name of the client, for people" },
          permissions: { ...PERMISSIONS, description: "All permissions that the client gets" },
        },
        result: { key: { type: "string", description: "The key that the client must connect with. It is told only here" } },
      },
      newKey: {
        description: "Give an approved client another key. The key before stops working",
        args: { uid: { type: "string", description: "The id of the client" } },
        result: { key: { type: "string", description: "The new key. It is told only here" } },
      },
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
        args: {
          plugin: { type: "string", description: "The name of the plugin" },
          asksFor: { type: "list", items: "string", description: "The permissions that the person has seen and agrees to" },
          parts: { type: "list", items: "string", description: "The parts of the plugin that the person has seen and agrees to" },
        },
      },
      turnOn: { description: "Use a plugin that has been turned off", args: { plugin: { type: "string", description: "The name of the plugin" } } },
      turnOff: { description: "Stop a plugin until it is turned on again", args: { plugin: { type: "string", description: "The name of the plugin" } } },
      restart: { description: "Restart the program of a plugin", args: { plugin: { type: "string", description: "The name of the plugin" } } },
      configure: {
        description: "Change settings of a plugin, and restart its program. Those that are not mentioned are kept",
        args: {
          plugin: { type: "string", description: "The name of the plugin" },
          values: { type: "map", items: "any", description: "The new values, by the names of the settings" },
          clear: { type: "list", items: "string", default: [], description: "Settings to forget" },
        },
      },
      detect: {
        description: "Look for values for the settings of a plugin. It fills in what is empty, if there is one choice",
        args: { plugin: { type: "string", description: "The name of the plugin" } },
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
          names: { type: "list", items: "string", description: "All addresses and names that the certificate is for" },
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
      draft: { ...FLOW, edit: true, default: { nodes: {}, links: {}, layout: {} }, description: "The nodes and links that are being edited. They run after a deploy" },
      autostart: { type: "boolean", edit: true, default: true, description: "Whether the flow starts together with the flow server" },
      folder: { type: "string", edit: true, default: "", maxLength: 200, description: 'Where it is in the list of flows, such as "Light/Hall"' },
    },
    outs: {
      active: { ...FLOW, description: "The nodes and links of the latest deploy" },
      deployedBy: { type: "struct", description: "Who made the latest deploy", fields: { client: "string", user: { type: "string", default: "" }, agent: { type: "string", default: "" } } },
      hasMandate: {
        type: "boolean",
        default: false,
        description: "It has the permissions of whoever deployed it. Otherwise it was deployed by an older version, and has those of the flow server",
      },
      status: { type: "enum", options: ["stopped", "starting", "running", "error"], persist: false, description: "How the flow works now" },
      errors: {
        type: "map",
        items: "string",
        persist: false,
        description: 'By place, such as "nodes.lamp", or "draft.links.l1" if it prevents a deploy',
      },
    },
    calls: {
      deploy: { edit: true, description: "Check the draft, and run it instead of the active flow" },
      start: { description: "Run the active nodes and links" },
      stop: { description: "Stop the flow. The nodes and links are kept" },
      rename: { ...RENAME, edit: true },
      changeDraft: {
        detail: true,
        edit: true,
        description: "Give the draft other nodes and links, if it still has those in `from`. New nodes get a place. The result tells what prevents a deploy",
        args: {
          from: { ...FLOW, description: "The draft that the change was made from" },
          to: { ...FLOW, description: "The new draft" },
        },
        result: { errors: { type: "map", items: "string", description: "What prevents a deploy, by place. Empty if nothing does" } },
      },
      deployDraft: {
        detail: true,
        edit: true,
        description: "Deploy, if the draft still is what somebody has seen and agreed to",
        args: { draft: { ...FLOW, description: "The draft that somebody has seen and agreed to" } },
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
        args: {
          object: { type: "string", description: "The id of the object" },
          port: { type: "string", description: 'The port of the object, such as "outs.temperature"' },
        },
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
            context: { type: "integer", default: 0, description: "The context length, in tokens. 0 if not known" },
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
        result: { token: { type: "string", description: "The token" } },
      },
      prepare: {
        description:
          "Make it ready for a question, and start it if that is needed. If it is not ready after a while, call it again",
        result: { isReady: { type: "boolean", description: "Whether requests can be sent now" } },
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
      runsOn: { type: "enum", options: ["processor", "graphics"], default: "processor", persist: false, description: "Whether the model uses the processor or the graphics card" },
      url: { type: "string", default: "", persist: false, detail: true, description: "Where programs on the same machine can reach it" },
    },
    calls: {
      prepare: {
        detail: true,
        description: "Start it if that is needed. If it is not ready after a while, call it again",
        result: { isReady: { type: "boolean", description: "Whether requests can be sent now" } },
      },
      token: { detail: true, description: "What requests to its address must have", result: { token: { type: "string", description: "The token" } } },
      install: { detail: true, description: "Get what it needs from the internet. The output `progress` tells how it goes" },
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
      sample: { type: "string", default: "", detail: true, description: "Is another one when the audio or the text is" },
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
        description: "Change the text of the sample and the settings",
        args: {
          text: { type: "string", description: "Exactly what is said in the sample" },
          settings: { type: "map", items: { type: "map", items: "any" }, description: "The settings for each model, by the id of its object" },
        },
      },
      listen: { detail: true, description: "The sample, as a WAV file in base64", result: { wav: { type: "string", description: "A WAV file in base64" } } },
      rename: RENAME,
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
        description: "Make a voice from a sample",
        args: {
          name: { type: "string", description: "The name of the voice" },
          text: { type: "string", description: "Exactly what is said in the sample" },
          wav: { type: "string", description: "A WAV file in base64, with 3 to 12 seconds of somebody who speaks whole sentences" },
        },
        result: { object: { type: "string", description: "The id of the new voice" } },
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
    description: "Writes what somebody says. The audio must tell where the speech starts and ends, as a button that is held does",
    icon: "ear",
    tags: ["ai", "audio"],
    ins: {
      audio: { type: "audio", description: "The speech to write down" },
      model: { type: "ref", of: "SpeechToTextModel@1", setting: true, description: "Without one, the one with the highest priority" },
    },
    outs: {
      text: { type: "string", default: "", description: "What was said last" },
      status: { type: "enum", options: ["idle", "listening", "working"], default: "idle", persist: false, description: "Listening is while somebody speaks, and working is while the model writes the text" },
      error: { type: "string", default: "", persist: false, detail: true, description: "Why the latest speech gave no text" },
      usedModel: { type: "string", default: "", detail: true, description: "The name of the model that wrote the latest text" },
      delay: { type: "number", default: 0, unit: "s", detail: true, description: "From the end of the latest speech until its text" },
    },
    events: {
      speechStarted: { description: "Somebody begins to speak. Link it to `stop` of what speaks, so that it can be interrupted" },
      transcribed: { description: "The text of what somebody said is ready", data: { text: { type: "string", description: "What was said" } } },
    },
  },
  {
    name: "TextToSpeech",
    version: 1,
    description: "Reads text aloud. It begins with the first sentence, while the rest is still being written",
    icon: "chat-text",
    tags: ["ai", "audio"],
    ins: {
      text: { type: "text", description: "Such as `writing` of a session" },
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
      status: { type: "enum", options: ["idle", "working", "speaking"], default: "idle", persist: false, description: "Working is before the first audio, and speaking is while there is audio" },
      error: { type: "string", default: "", persist: false, detail: true, description: "Why the latest text could not be spoken" },
      usedModel: { type: "string", default: "", detail: true, description: "The name of the model that spoke last" },
      delay: { type: "number", default: 0, unit: "s", detail: true, description: "From the first text until the first audio" },
    },
    events: { finished: { description: "It has said everything, or was stopped" } },
    calls: {
      say: { description: "Speak a complete text", args: { text: { type: "string", description: "The text to speak" } } },
      stop: { description: "Be silent at once, and forget the rest of this text" },
    },
  },
  {
    name: "Functions",
    version: 1,
    description: "Functions and scripts, with their code. They need the permission `code`",
    icon: "function",
    tags: ["system"],
    outs: {
      functions: { ...versionsOf(CODE), description: "The functions, by name" },
      scripts: { ...versionsOf(SCRIPT), description: "The scripts, by name" },
    },
    calls: {
      save: {
        description: "Make a function, or a new version of it. Flows keep the version that they have",
        args: { name: { type: "string", description: "The name of the function" }, ...CODE },
        result: { type: { type: "string", description: "The type that was made, with its version" } },
      },
      saveScript: {
        description: "The same for a script",
        args: { name: { type: "string", description: "The name of the script" }, ...SCRIPT },
        result: { type: { type: "string", description: "The type that was made, with its version" } },
      },
      remove: { description: "Remove a function or script that no flow has", args: { name: { type: "string", description: "The name of the function or the script" } } },
      try: {
        description: "Run the code of a function once with these values, without saving it",
        args: { ...CODE, values: { type: "map", items: "any", default: {}, description: "The value of each input, by name" } },
        result: { outs: { type: "map", items: "any", description: "The value of each output, by name" } },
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
        args: {
          name: { type: "string", description: "The name of the flow" },
          draft: { ...FLOW, description: "The nodes and links of the flow" },
        },
        result: {
          flow: { type: "string", description: "The id of the new flow" },
          errors: { type: "map", items: "string", description: "What prevents a deploy, by place. Empty if nothing does" },
        },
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
        result: { object: { type: "string", description: "The id of the new shared value" } },
      },
    },
  },
  {
    name: "Dashboard",
    version: 1,
    description: "A page with tiles that show and set objects",
    icon: "squares-four",
    ins: { content: { ...DASHBOARD, setting: true, edit: true, default: {}, description: "The tiles, and where they are" } },
    calls: {
      rename: { ...RENAME, edit: true },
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
          content: { ...DASHBOARD, description: "The dashboard as it is now" },
          tiles: {
            type: "map",
            description: "By id: new tiles, and changes to others. What is left out stays as it is",
            items: {
              type: "struct",
              fields: {
                object: { type: "string", default: "", description: "Shows it with the tile that fits it" },
                port: { type: "string", default: "", description: 'Only this output of it, such as "temperature"' },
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
        result: { content: { ...DASHBOARD, description: "The dashboard with the changes" } },
      },
    },
  },
  {
    name: "Scenes",
    version: 1,
    description: 'A group of objects with scenes, which are saved combinations of settings, such as "Evening" for the lamps in the kitchen',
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
      showMembers: { type: "boolean", default: false, setting: true, edit: true, label: "Show each device in the tile", description: "Whether the tile of the group has a line for each member" },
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
        description: "What each scene says, by scene, object and input",
      },
      base: {
        type: "map",
        items: { type: "map", items: "any" },
        default: {},
        detail: true,
        description: "What the sliders begin from, by object and input",
      },
    },
    calls: {
      choose: { description: "Use a scene. The sliders begin again", args: { scene: { type: "string", description: "Its name" } } },
      save: { edit: true, description: "Make a scene from how everything is now, or replace it", args: { scene: { type: "string", description: "Its name" } } },
      forget: { detail: true, edit: true, description: "Remove a scene", args: { scene: { type: "string", description: "The name of the scene" } } },
      adjusted: {
        detail: true,
        description: "Tell that somebody has changed one member by itself, so that the sliders go on from there. It sets nothing",
        args: {
          object: { type: "string", description: "The id of the member" },
          values: { type: "map", items: "any", description: "How it is now, by the name of the input" },
        },
      },
      rename: { ...RENAME, edit: true },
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
        args: { name: { type: "string", description: "The name of the group" }, members: { type: "list", items: "string", default: [], description: "The ids of objects" } },
        result: { object: { type: "string", description: "The id of the new group" } },
      },
      setMembers: { edit: true, description: "Decide what belongs to a group", args: { object: { type: "string", description: "The id of the group" }, members: { type: "list", items: "string", description: "The ids of all objects that the group has from now on" } } },
      remove: { edit: true, description: "Remove a group and its scenes", args: { object: { type: "string", description: "The id of the group" } } },
    },
  },
  {
    name: "Harness",
    version: 1,
    description: "Does the work for one session with an AI agent. The parent type of all harness types",
    icon: "terminal-window",
    tags: ["ai"],
    ins: {
      agent: { type: "ref", of: "Agent@1", description: "The agent that answers. Without one, that of the session" },
      session: { type: "ref", of: "Session@1", setting: true, description: "The session to work with. Without one, it begins a new one" },
    },
    outs: {
      status: {
        type: "enum",
        options: ["idle", "loading", "working", "waiting", "error"],
        default: "idle",
        description: "Loading is waiting for the model provider to start, and waiting is for a person",
      },
      error: { type: "string", default: "", detail: true, description: "Why it failed" },
      answer: { type: "string", default: "", description: "The latest complete answer" },
      writing: {
        type: "text",
        description: "The text of the answers while they are written, such as for a voice. It starts anew after each tool call",
      },
      currentSession: { type: "ref", of: "Session@1", detail: true, description: "The session that it works with, also when it has begun one itself" },
      partial: {
        type: "struct",
        detail: true,
        description: "The answer that is being written. The session gets it when it is complete",
        fields: {
          id: { type: "string", description: "The id that the entry in the session will get" },
          turn: { type: "string", default: "" },
          text: { type: "string", default: "" },
          thinking: { type: "string", default: "", description: "What the model thinks before it answers" },
        },
      },
      requests: REQUESTS,
      queued: {
        type: "list",
        default: [],
        detail: true,
        description: "The messages that wait for their turn",
        items: {
          type: "struct",
          fields: {
            text: "string",
            pictures: { type: "list", items: "string", default: [], description: "Their names in the session" },
            by: { type: "map", items: "string", default: {}, description: "Who sent it" },
          },
        },
      },
      speed: { type: "number", default: 0, detail: true, unit: "tokens/s", description: "Of the latest answer. 0 if not known" },
    },
    events: {
      part: {
        detail: true,
        description: "A part of an answer, while it is being written",
        data: {
          id: { type: "string", description: "The id that the entry in the session will get" },
          turn: { type: "string", description: "The id of the entry that began the turn" },
          part: { type: "enum", options: ["text", "thinking"], description: "Whether this belongs to the answer or to what the model thinks" },
          at: { type: "integer", description: "Where in the text it belongs" },
          text: { type: "string", description: "The new text" },
        },
      },
      answered: { description: "An answer is complete", data: { text: { type: "string", description: "The whole answer" } } },
    },
    calls: {
      send: {
        description: "Send a message to the agent. It waits for its turn if an answer is being written",
        args: { text: { type: "string", description: "The message" }, pictures: PICTURES },
      },
      stop: { detail: true, description: "Stop the turn, and forget the messages that wait" },
      reply: REPLY,
      retry: { detail: true, description: "Do the latest turn again" },
    },
  },
  {
    name: "Agent",
    version: 1,
    description: "How an AI model should behave, for any number of sessions. It does nothing by itself",
    icon: "robot",
    tags: ["ai"],
    ins: {
      harnessType: {
        type: "string",
        default: "",
        setting: true,
        edit: true,
        description: "The type of the harness that works with its sessions, such as `pi.Harness`. Without one, the first that fits",
      },
      languageModel: { ...MODEL, setting: true, edit: true, description: "The language model that answers" },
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
      agent: { type: "ref", of: "Agent@1", description: "Itself, to link to a harness" },
      isTrusted: {
        type: "boolean",
        default: false,
        detail: true,
        description: "It does not ask before it uses files and commands",
      },
    },
    calls: {
      rename: { ...RENAME, edit: true },
      trust: {
        detail: true,
        edit: true,
        description: "Let it use files and commands without asking. This needs the permission `system`",
        args: { isTrusted: { type: "boolean", description: "True to stop asking, and false to ask again" } },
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
        description: "Make instructions that any number of agents can be linked to",
        args: {
          name: { type: "string", description: "The name of the instructions, and of their file" },
          text: { type: "string", description: "How an agent should behave" },
        },
        result: { object: { type: "string", description: "The id of the new instructions" } },
      },
      createSkill: {
        description: "This needs the permission `code`",
        args: {
          name: { type: "string", description: "The name of the skill, and of its folder" },
          description: { type: "string", description: "When an agent should use it" },
          text: { type: "string", description: "What it should do then" },
        },
        result: { object: { type: "string", description: "The id of the new skill" } },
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
      lastUsed: { type: "time", description: "When the program last used a tool" },
      requests: REQUESTS,
      toolCalls: {
        type: "map",
        default: {},
        detail: true,
        description: "Its latest tool calls. Their names are in the order that they came",
        items: {
          type: "struct",
          fields: {
            title: "string",
            time: "time",
            isChange: { type: "boolean", default: false, description: "It was not only to read something" },
            input: { type: "string", default: "" },
            output: { type: "string", default: "" },
            status: { type: "enum", options: ["running", "done", "error"] },
          },
        },
      },
    },
    calls: {
      newToken: {
        detail: true,
        description: "Make the token that the program must have. It is told only once, and the one before stops working",
        result: { token: { type: "string", description: "The token" } },
      },
      reply: REPLY,
      rename: RENAME,
    },
  },
  {
    name: "Session",
    version: 1,
    description: "The log of the work with an agent. A harness does the work",
    icon: "chat-circle",
    tags: ["ai"],
    ins: {
      agent: { type: "ref", of: "Agent@1", description: "The agent that answers, from the next turn" },
      keep: { type: "boolean", default: false, setting: true, description: "Never remove it by itself" },
      keepDays: {
        type: "integer",
        min: 0,
        max: 36500,
        unit: "days",
        setting: true,
        description: "How long after its last use this session is kept. With 0, for ever. Without a value, the session manager decides",
      },
      thinking: { type: "string", default: "", setting: true, description: "How much the model thinks first. Without one, as its agent says" },
      readAloud: { ...READ_ALOUD, setting: true },
    },
    outs: {
      startedBy: { ...STARTED_BY, description: "The person or the node that started the session" },
      harness: { type: "string", default: "", description: "The id of the harness that works with it now. Empty if there is none" },
      file: { type: "string", default: "", detail: true, description: "The file with the log, which has one entry in each line, as JSON" },
      lastUsed: { type: "time", detail: true, description: "When the session was last used" },
      usage: {
        type: "struct",
        detail: true,
        description: "In tokens, for the whole session",
        default: { input: 0, output: 0 },
        fields: { input: "integer", output: "integer" },
      },
    },
    events: {
      entry: {
        detail: true,
        description: "Something has been added to the log, such as a message or a tool call. The history of this event has the earlier entries",
        data: {
          entry: {
            type: "map",
            items: "any",
            description: "It has `id`, `time`, `turn`, and one field that tells what it is, such as `message`. Long texts are shortened, and it then has `isShortened`",
          },
        },
      },
    },
  },
  {
    name: "AskAgent",
    version: 1,
    description: "Asks an agent, with a new session for each question. Questions wait for each other, so none is lost",
    icon: "question",
    tags: ["ai"],
    ins: {
      agent: { type: "ref", of: "Agent@1", description: "The agent that answers" },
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
            session: { type: "string", default: "", description: "Its session, if that has begun" },
            client: { type: "string", default: "", description: "Who asked" },
            maySystem: { type: "boolean", default: false, description: "Whoever asked has the permission `system`" },
          },
        },
      },
    },
    events: {
      answered: {
        description: "The agent has answered a question",
        data: {
          question: { type: "string", description: "The question that was asked" },
          text: { type: "string", description: "The answer" },
          session: { type: "string", description: "The id of the session with the question and the answer" },
        },
      },
    },
    calls: {
      ask: {
        seconds: MOST_CALL_SECONDS,
        description: "Ask the agent something. It returns when the agent has answered, and the event `answered` has the answer too",
        args: { text: { type: "string", description: "The question" } },
        result: { text: { type: "string", default: "", description: "The answer" } },
      },
    },
  },
  {
    name: "Tool",
    version: 2,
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
    calls: {
      use: {
        detail: true,
        // The object itself ends the call after its setting `seconds`.
        seconds: MOST_CALL_SECONDS,
        description: "Use the tool. It returns when the tool has a result",
        args: { text: { type: "string", default: "", description: "What the agent writes to the tool" } },
        result: { text: { type: "string", default: "", description: "The result, for the agent. Empty if there is nothing to tell" } },
      },
    },
  },
  {
    name: "SessionManager",
    version: 1,
    description: "Starts sessions, lists them, and removes the old ones",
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
        description: "How long after its last use a session is kept. With 0, for ever",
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
        description: "All sessions, by their ids",
        items: {
          type: "struct",
          fields: {
            title: "string",
            agent: { type: "string", default: "" },
            agentName: { type: "string", default: "" },
            provider: { type: "string", default: "" },
            model: { type: "string", default: "" },
            harness: { type: "string", default: "", description: "The id of the harness that works with it now" },
            harnessType: { type: "string", default: "", description: 'Such as "pi.Harness"' },
            node: { type: "string", default: "" },
            status: { type: "string", default: "", description: "That of its harness" },
            lastUsed: { type: "time", default: 0 },
            keep: { type: "boolean", default: false, description: "It is never removed by itself, also because a node in a flow works with it" },
            keepDays: { type: "integer", default: -1, description: "Its own time. With 0, it is kept for ever, and -1 means that it has none of its own" },
          },
        },
      },
    },
    events: {
      started: { description: "A session was started", data: { session: { type: "string", description: "The id of the session" } } },
      finished: { description: "An answer in a session is complete", data: { session: { type: "string", description: "The id of the session" }, text: { type: "string", description: "The whole answer" } } },
      needsPerson: { description: "A session or an MCP client waits for an answer to a request", data: {
          session: { type: "string", description: "The id of the session or the MCP client" },
          title: { type: "string", description: "The title of the request" },
        } },
    },
    calls: {
      start: {
        description: "Start a session, with a first message",
        args: {
          agent: { type: "string", description: "The id of the agent" },
          text: { type: "string", description: "The first message" },
          pictures: PICTURES,
          thinking: { type: "string", default: "", description: "As the input of the session" },
          readAloud: READ_ALOUD,
        },
        result: {
          session: { type: "string", description: "The id of the new session" },
          harness: { type: "string", description: "The id of the harness that works with it" },
        },
      },
      open: {
        detail: true,
        description: "The harness that works with a session, which is created if there is none. Call it before each message",
        args: { session: { type: "string", description: "The id of the session" } },
        result: { harness: { type: "string", description: "The id of the harness" } },
      },
      claim: {
        detail: true,
        description: "Take a session for a harness, or a new one. Only the client that owns the harness can do this",
        args: {
          harness: { type: "string", description: "The id of the harness" },
          session: { type: "string", default: "", description: "The id of the session. Without one, a new one" },
          agent: { type: "string", default: "", description: "The agent of a new session" },
        },
        result: {
          session: { type: "string", description: "The id of the session" },
          folder: { type: "string", description: "Where its files are" },
        },
      },
      append: {
        detail: true,
        description: "Add entries to a session. Only the client that owns its harness can do this",
        args: {
          harness: { type: "string", description: "The id of the harness" },
          session: { type: "string", description: "The id of the session" },
          part: { type: "string", description: "A list of entries as JSON, or a part of that text" },
          at: { type: "integer", min: 0, default: 0, description: "Where in the text the part begins" },
          isLast: { type: "boolean", default: true, description: "The text is complete" },
        },
      },
      savePictures: {
        detail: true,
        description: "Save pictures in the session of a harness. Only the client that owns the harness can do this",
        args: { harness: { type: "string", description: "The id of the harness" }, pictures: PICTURES },
        result: { names: { type: "list", items: "string", description: "Their names in the session, for a message" } },
      },
      picture: {
        detail: true,
        description: "A picture that was sent with a message",
        args: { session: { type: "string", description: "The id of the session" }, name: { type: "string", description: "The name of the picture in the message" } },
        result: { type: { type: "string", description: "The media type of the picture, such as `image/jpeg`" }, data: { type: "string", description: "In base64" } },
      },
      whole: {
        detail: true,
        description: "A part of an entry that the event `entry` has shortened, as JSON",
        args: {
          session: { type: "string", description: "The id of the session" },
          entry: { type: "string", description: "The id of the entry" },
          at: { type: "integer", min: 0, default: 0, description: "Where in the text to begin" },
        },
        result: { part: { type: "string", description: "A part of the text" }, isLast: { type: "boolean", description: "There is no more" } },
      },
      rename: {
        detail: true,
        description: "Give a session another title",
        args: { session: { type: "string", description: "The id of the session" }, name: { type: "string", description: "The new title" } },
      },
      remove: {
        description: "Remove all sessions that fit, except those that are kept or being used",
        args: {
          select: { ...SELECT_SESSIONS, description: "Which sessions to remove. Everything that is given must fit" },
          unusedDays: { type: "integer", min: 0, default: 0, description: "Only those not used for this long" },
          isTrial: { type: "boolean", default: false, description: "Only tell how many it would remove" },
        },
        result: { count: { type: "integer", description: "How many sessions were removed, or would be" } },
      },
      cleanUp: { description: "Remove the old ones now", result: { count: { type: "integer", description: "How many sessions were removed" } } },
    },
  },
] as const satisfies readonly TypeDef[];
