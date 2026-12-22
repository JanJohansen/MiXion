import { computeOuts, defineNodeType } from "@mixion/sdk/node-type";

const Constant = defineNodeType(
  {
    name: "logic.Constant",
    version: 1,
    description: "Always has the same value",
    icon: "cube",
    ins: { value: { type: "$T", setting: true, description: "The value to have" } },
    outs: { value: { type: "$T", description: "The same value, from when the flow starts" } },
  },
  { label: "Constant", category: "Values", compute: ({ value }) => ({ value }) },
);

const Not = defineNodeType(
  {
    name: "logic.Not",
    version: 1,
    description: "Off when the input is on, and on when it is off",
    icon: "prohibit",
    ins: { input: { type: "boolean", description: "What to turn around" } },
    outs: { output: { type: "boolean", description: "The opposite of the input" } },
  },
  { label: "Not", category: "Logic", compute: ({ input }) => ({ output: !input }) },
);

const And = defineNodeType(
  {
    name: "logic.And",
    version: 1,
    description: "On when everything linked to it is on",
    icon: "intersect",
    ins: { input: { type: "boolean", multi: true, description: "Any number of links" } },
    outs: { output: { type: "boolean", description: "On when all of them are on" } },
  },
  { label: "And", category: "Logic", compute: ({ input }) => ({ output: input.every(Boolean) }) },
);

const Or = defineNodeType(
  {
    name: "logic.Or",
    version: 1,
    description: "On when something linked to it is on",
    icon: "unite",
    ins: { input: { type: "boolean", multi: true, description: "Any number of links" } },
    outs: { output: { type: "boolean", description: "On when at least one of them is on" } },
  },
  { label: "Or", category: "Logic", compute: ({ input }) => ({ output: input.some(Boolean) }) },
);

const Equals = defineNodeType(
  {
    name: "logic.Equals",
    version: 1,
    description: "On when both values are the same",
    icon: "equals",
    ins: { a: { type: "$T", description: "One value" }, b: { type: "$T", description: "The value to compare it with, of the same type" } },
    outs: { output: { type: "boolean", description: "On while they are the same" } },
  },
  { label: "Equals", category: "Logic", compute: ({ a, b }) => ({ output: toKey(a) === toKey(b) }) },
);

const Select = defineNodeType(
  {
    name: "logic.Select",
    version: 1,
    description: "Chooses between two values",
    icon: "git-fork",
    ins: {
      condition: { type: "boolean", description: "Decides which value is used" },
      yes: { type: "$T", description: "Used while the condition is on" },
      no: { type: "$T", description: "Used while the condition is off" },
    },
    outs: { output: { type: "$T", description: "The value that was chosen" } },
  },
  { label: "Select", category: "Logic", compute: (ins) => ({ output: ins.condition ? ins.yes : ins.no }) },
);

const Fallback = defineNodeType(
  {
    name: "logic.Fallback",
    version: 1,
    description: "Replaces a value that has been missing or stale for a time",
    icon: "shield-check",
    ins: {
      value: { type: "$T", description: "Passed on while it is there" },
      fallback: { type: "$T", setting: true, description: "Used instead when the value has been gone for long enough" },
      after: { type: "number", unit: "s", min: 0, max: 2_000_000, default: 30, setting: true, description: "How long the value may be gone first" },
    },
    outs: { value: { type: "$T", description: "The value, or what replaces it" } },
  },
  {
    label: "Fallback",
    category: "Values",
    run({ ins, outs }) {
      let missingSince: number | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const update = () => {
        clearTimeout(timer);
        const { value, stale } = ins.value;
        if (value !== null && !stale) {
          missingSince = null;
          return outs.value.set(value);
        }
        missingSince ??= Date.now();
        const remaining = missingSince + ins.after.value! * 1000 - Date.now();
        if (remaining <= 0) return outs.value.set(ins.fallback.value, { stale: ins.fallback.stale });
        outs.value.set(value, { stale });
        timer = setTimeout(update, remaining);
      };
      for (const port of [ins.value, ins.fallback, ins.after]) port.onUpdate(update);
      update();
      return () => clearTimeout(timer);
    },
  },
);

const Initial = defineNodeType(
  {
    name: "logic.Initial",
    version: 1,
    description: "Has a first value until it gets another one",
    icon: "flag",
    ins: {
      value: { type: "$T", description: "Passed on from the first time that it has a value" },
      initial: { type: "$T", setting: true, description: "Used until then" },
    },
    outs: { value: { type: "$T", description: "The first value, and then the one that is linked" } },
  },
  {
    label: "Initial",
    category: "Values",
    run({ ins, outs }) {
      let hasValue = false;
      const update = () => {
        hasValue ||= ins.value.value !== null;
        const { value, stale } = hasValue ? ins.value : ins.initial;
        outs.value.set(value, { stale });
      };
      for (const port of [ins.value, ins.initial]) port.onUpdate(update);
      update();
    },
  },
);

const Start = defineNodeType(
  {
    name: "logic.Start",
    version: 1,
    description: "Sends an event when the flow starts, and when somebody asks for it",
    icon: "play",
    // The flow server calls `start` in node types with this tag when everything has been linked.
    tags: ["start"],
    events: { started: { description: "The flow has started. Not sent when changes are deployed to a flow that runs" } },
    calls: { start: { label: "Start", control: true, description: "Send the event now" } },
  },
  { label: "Start", category: "Events", run: ({ calls, events }) => calls.start.handle(() => events.started.emit()) },
);

const Send = defineNodeType(
  {
    name: "logic.Send",
    version: 1,
    description: "Sends its value as an event, which can set an input",
    icon: "paper-plane-tilt",
    ins: { value: { type: "$T", setting: true, description: "What to send" } },
    events: { sent: { description: "Sent each time that `send` is called", data: { value: { type: "$T", description: "The value of the input" } } } },
    calls: { send: { label: "Send", control: true, description: "Send the value now" } },
  },
  {
    label: "Send",
    category: "Events",
    run({ ins, events, calls }) {
      calls.send.handle(() => {
        const { value } = ins.value;
        if (value === null) throw new Error("There is no value to send");
        events.sent.emit({ value });
      });
    },
  },
);

const Text = defineNodeType(
  {
    name: "logic.Text",
    version: 1,
    description: "A text with values in it, such as \"It is {a} degrees outside\". It can be sent as a question",
    icon: "text-t",
    ins: {
      text: { type: "string", default: "", setting: true, description: "{a} to {d} are replaced by the values" },
      a: { type: "any", description: "Replaces {a} in the text" },
      b: { type: "any", description: "Replaces {b} in the text" },
      c: { type: "any", description: "Replaces {c} in the text" },
      d: { type: "any", description: "Replaces {d} in the text" },
    },
    outs: { text: { type: "string", description: "Not set while a value in it is missing" } },
    events: { sent: { description: "Sent each time that `send` is called, such as to an agent", data: { text: { type: "string", description: "The text, with the values in it" } } } },
    calls: {
      send: {
        label: "Send",
        control: true,
        description: "Send the text now, and return it to a call output that is linked to this. Fails while a value in it is missing",
        result: { text: { type: "string", default: "", description: "The text, with the values in it" } },
      },
    },
  },
  {
    label: "Text",
    category: "Values",
    run(node) {
      computeOuts(node, (ins) => ({
        // Only the values that are in the text are read, so that the others are not needed.
        text: ins.text.replace(/\{([a-d])\}/g, (_: string, name: string) => toText(ins[name])),
      }));
      node.calls.send.handle(() => {
        const text = node.outs.text.value;
        if (text === null) throw new Error("A value in the text is not known yet");
        node.events.sent.emit({ text });
        return { text };
      });
    },
  },
);

const TextBox = defineNodeType(
  {
    name: "logic.TextBox",
    version: 1,
    description: "A field on the node. What somebody writes in it is sent when they press Enter",
    icon: "textbox",
    outs: { text: { type: "string", description: "What was written last" } },
    events: { entered: { description: "Somebody has pressed Enter", data: { text: { type: "string", description: "What was written" } } } },
    calls: { enter: { control: true, description: "Write a text, as if somebody did it on the node", args: { text: { type: "string", label: "Write, and press Enter", description: "The text to write" } } } },
  },
  {
    label: "Text box",
    category: "Display",
    run: ({ outs, events, calls }) =>
      calls.enter.handle(({ text }) => {
        outs.text.set(text);
        events.entered.emit({ text });
      }),
  },
);

const Show = defineNodeType(
  {
    name: "logic.Show",
    version: 1,
    description: "Shows a value on the node, and passes it on. There is room for a long text",
    icon: "eye",
    ins: { input: { type: "$T", description: "What to show" } },
    outs: { output: { type: "$T", control: true, description: "The same value, for the next node" } },
  },
  { label: "Show", category: "Display", compute: ({ input }) => ({ output: input }) },
);

const OnChange = defineNodeType(
  {
    name: "logic.OnChange",
    version: 1,
    description: "Turns a new value into an event, which can make a call or set an input",
    icon: "lightning",
    ins: { input: { type: "$T", description: "The value to follow. The first one after a start is not a change" } },
    events: {
      changed: { description: "The value is different", data: { value: { type: "$T", description: "The new value" } } },
      turnedOn: { description: "The value has become true" },
      turnedOff: { description: "The value has become false" },
    },
  },
  {
    label: "On change",
    category: "Events",
    run({ ins, events }) {
      let previous = ins.input.value;
      ins.input.onChange((value) => {
        // The first value after a start is not a change.
        const isFirst = previous === null;
        previous = value;
        if (isFirst || value === null) return;
        events.changed.emit({ value });
        if (value === true) events.turnedOn.emit();
        if (value === false) events.turnedOff.emit();
      });
    },
  },
);

const Convert = defineNodeType(
  {
    name: "logic.Convert",
    version: 1,
    description: "The value as a number, a text, and on or off. Not set if that is not possible",
    icon: "swap",
    ins: { input: { type: "any", description: "Any value" } },
    outs: {
      number: { type: "number", description: "Also from a text such as \"21.5\". On is 1, and off is 0" },
      text: { type: "string", description: "As a text. Lists and structs are written as JSON" },
      boolean: { type: "boolean", description: "Off for 0, \"off\", \"no\" and \"false\", and on for other numbers, \"on\", \"yes\" and \"true\"" },
    },
  },
  {
    label: "Convert",
    category: "Values",
    compute: ({ input }) => ({ number: toNumber(input), text: toText(input), boolean: toBoolean(input) }),
  },
);

const Log = defineNodeType(
  {
    name: "logic.Log",
    version: 1,
    description: "Remembers the latest 1000 values",
    icon: "list-dashes",
    ins: { input: { type: "any", description: "The value to remember, each time that it changes" } },
  },
  { label: "Log", category: "Display", keep: { "ins.input": 1000 }, run: () => {} },
);

const Collect = defineNodeType(
  {
    name: "logic.Collect",
    version: 1,
    description: "Keeps the latest values in a list, for a graph or an average. The list is empty after a restart",
    icon: "tray",
    ins: {
      input: { type: "$T", description: "The value to collect. It is not added while it is stale" },
      most: { type: "integer", min: 1, max: 2000, default: 300, setting: true, label: "Number of values", description: "The oldest one goes when there are more" },
      every: { type: "number", unit: "s", min: 0, max: 86_400, default: 0, setting: true, label: "Every", description: "How often a value is added. 0 is each time that it changes" },
    },
    outs: {
      points: { type: "list", items: { type: "struct", fields: { time: "time", value: "$T" } }, description: "The values with the time of each, oldest first" },
      values: { type: "list", items: "$T", description: "The values alone" },
    },
    calls: { clear: { label: "Clear", control: true, description: "Begin again with an empty list" } },
  },
  {
    label: "Collect",
    category: "Values",
    run: ({ ins, outs, calls }) => {
      let points: { time: number; value: any }[] = [];
      let timer: ReturnType<typeof setInterval> | undefined;
      const show = () => {
        points = points.slice(-ins.most.value!);
        outs.points.set(points);
        outs.values.set(points.map(({ value }) => value));
      };
      const add = () => {
        // A value from a sensor that is gone is not a new one.
        if (ins.input.value === null || ins.input.stale) return;
        points = [...points, { time: Date.now(), value: ins.input.value }];
        show();
      };
      // The first one is there at once, also if the others are added now and then.
      ins.input.onUpdate(() => (ins.every.value === 0 || points.length === 0) && add());
      const begin = () => {
        clearInterval(timer);
        if (ins.every.value! > 0) timer = setInterval(add, ins.every.value! * 1000);
      };
      ins.every.onChange(begin);
      ins.most.onChange(show);
      calls.clear.handle(() => {
        points = [];
        show();
      });
      show();
      add();
      begin();
      return () => clearInterval(timer);
    },
  },
);

/** The same text for equal values, whatever the order of the fields. */
function toKey(value: unknown): string {
  return JSON.stringify(value, (_, item) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

function toNumber(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  if (typeof value !== "string" || value.trim() === "") return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function toText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function toBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const word = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (["true", "on", "yes", "1"].includes(word)) return true;
  return ["false", "off", "no", "0"].includes(word) ? false : null;
}

export default [Constant, And, Or, Not, Equals, Select, Fallback, Initial, Start, Send, Text, TextBox, Show, OnChange, Convert, Collect, Log];
