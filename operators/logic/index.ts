import { computeOuts, defineOperator } from "@mixion/sdk/operator";

const category = "Logic";

const Constant = defineOperator(
  {
    name: "logic.Constant",
    version: 1,
    description: "Always has the same value",
    ins: { value: { type: "$T", setting: true } },
    outs: { value: "$T" },
  },
  { label: "Constant", category, compute: ({ value }) => ({ value }) },
);

const Not = defineOperator(
  {
    name: "logic.Not",
    version: 1,
    description: "Off when the input is on, and on when it is off",
    ins: { input: "boolean" },
    outs: { output: "boolean" },
  },
  { label: "Not", category, compute: ({ input }) => ({ output: !input }) },
);

const And = defineOperator(
  {
    name: "logic.And",
    version: 1,
    description: "On when everything linked to it is on",
    ins: { input: { type: "boolean", multi: true } },
    outs: { output: "boolean" },
  },
  { label: "And", category, compute: ({ input }) => ({ output: input.every(Boolean) }) },
);

const Or = defineOperator(
  {
    name: "logic.Or",
    version: 1,
    description: "On when something linked to it is on",
    ins: { input: { type: "boolean", multi: true } },
    outs: { output: "boolean" },
  },
  { label: "Or", category, compute: ({ input }) => ({ output: input.some(Boolean) }) },
);

const Equals = defineOperator(
  {
    name: "logic.Equals",
    version: 1,
    description: "On when both values are the same",
    ins: { a: "$T", b: "$T" },
    outs: { output: "boolean" },
  },
  { label: "Equals", category, compute: ({ a, b }) => ({ output: toKey(a) === toKey(b) }) },
);

const Select = defineOperator(
  {
    name: "logic.Select",
    version: 1,
    description: "Chooses between two values",
    ins: { condition: "boolean", yes: "$T", no: "$T" },
    outs: { output: "$T" },
  },
  { label: "Select", category, compute: (ins) => ({ output: ins.condition ? ins.yes : ins.no }) },
);

const Fallback = defineOperator(
  {
    name: "logic.Fallback",
    version: 1,
    description: "Replaces a value that has been missing or stale for a time",
    ins: {
      value: "$T",
      fallback: { type: "$T", setting: true },
      after: { type: "number", unit: "s", min: 0, max: 2_000_000, default: 30, setting: true },
    },
    outs: { value: "$T" },
  },
  {
    label: "Fallback",
    category,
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

const Initial = defineOperator(
  {
    name: "logic.Initial",
    version: 1,
    description: "Has a first value until it gets another one",
    ins: { value: "$T", initial: { type: "$T", setting: true } },
    outs: { value: "$T" },
  },
  {
    label: "Initial",
    category,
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

const Start = defineOperator(
  {
    name: "logic.Start",
    version: 1,
    description: "Sends an event when the flow starts, and when somebody asks for it",
    // The flow server calls `start` in operators with this tag when everything has been linked.
    tags: ["start"],
    events: { started: {} },
    calls: { start: { label: "Start", control: true, description: "Send the event now" } },
  },
  { label: "Start", category, run: ({ calls, events }) => calls.start.handle(() => events.started.emit()) },
);

const Send = defineOperator(
  {
    name: "logic.Send",
    version: 1,
    description: "Sends its value as an event, which can set an in",
    ins: { value: { type: "$T", setting: true } },
    events: { sent: { data: { value: "$T" } } },
    calls: { send: { label: "Send", control: true } },
  },
  {
    label: "Send",
    category,
    run({ ins, events, calls }) {
      calls.send.handle(() => {
        const { value } = ins.value;
        if (value === null) throw new Error("There is no value to send");
        events.sent.emit({ value });
      });
    },
  },
);

const Text = defineOperator(
  {
    name: "logic.Text",
    version: 1,
    description: "A text with values in it, such as \"It is {a} degrees outside\". It can be sent as a question",
    ins: {
      text: { type: "string", default: "", setting: true, description: "{a} to {d} are replaced by the values" },
      a: "any",
      b: "any",
      c: "any",
      d: "any",
    },
    outs: { text: { type: "string", description: "Not set while a value in it is missing" } },
    events: { sent: { data: { text: "string" } } },
    calls: { send: { label: "Send", control: true } },
  },
  {
    label: "Text",
    category,
    run(node) {
      computeOuts(node, (ins) => ({
        // Only the values that are in the text are read, so that the others are not needed.
        text: ins.text.replace(/\{([a-d])\}/g, (_: string, name: string) => toText(ins[name])),
      }));
      node.calls.send.handle(() => {
        const text = node.outs.text.value;
        if (text === null) throw new Error("A value in the text is not known yet");
        node.events.sent.emit({ text });
      });
    },
  },
);

const TextBox = defineOperator(
  {
    name: "logic.TextBox",
    version: 1,
    description: "A field on the node. What somebody writes in it is sent when they press Enter",
    outs: { text: "string" },
    events: { entered: { data: { text: "string" } } },
    calls: { enter: { control: true, args: { text: { type: "string", label: "Write, and press Enter" } } } },
  },
  {
    label: "Text box",
    category,
    run: ({ outs, events, calls }) =>
      calls.enter.handle(({ text }) => {
        outs.text.set(text);
        events.entered.emit({ text });
      }),
  },
);

const Show = defineOperator(
  {
    name: "logic.Show",
    version: 1,
    description: "Shows a value on the node, and passes it on. There is room for a long text",
    ins: { input: "$T" },
    outs: { output: { type: "$T", control: true } },
  },
  { label: "Show", category, compute: ({ input }) => ({ output: input }) },
);

const OnChange = defineOperator(
  {
    name: "logic.OnChange",
    version: 1,
    description: "Turns a new value into an event, which can make a call or set an in",
    ins: { input: "$T" },
    events: {
      changed: { description: "The value is different", data: { value: "$T" } },
      turnedOn: { description: "The value has become true" },
      turnedOff: { description: "The value has become false" },
    },
  },
  {
    label: "On change",
    category,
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

const Convert = defineOperator(
  {
    name: "logic.Convert",
    version: 1,
    description: "The value as a number, a text, and on or off. Not set if that is not possible",
    ins: { input: "any" },
    outs: { number: "number", text: "string", boolean: "boolean" },
  },
  {
    label: "Convert",
    category,
    compute: ({ input }) => ({ number: toNumber(input), text: toText(input), boolean: toBoolean(input) }),
  },
);

const Log = defineOperator(
  {
    name: "logic.Log",
    version: 1,
    description: "Remembers the latest 1000 values",
    ins: { input: "any" },
  },
  { label: "Log", category, keep: { "ins.input": 1000 }, run: () => {} },
);

const Collect = defineOperator(
  {
    name: "logic.Collect",
    version: 1,
    description: "Keeps the latest values in a list, for a graph or an average. The list is empty after a restart",
    ins: {
      input: "$T",
      most: { type: "integer", min: 1, max: 2000, default: 300, setting: true, label: "Number of values", description: "The oldest one goes when there are more" },
      every: { type: "number", unit: "s", min: 0, max: 86_400, default: 0, setting: true, label: "Every", description: "How often a value is added. 0 is each time that it changes" },
    },
    outs: {
      points: { type: "list", items: { type: "struct", fields: { time: "time", value: "$T" } }, description: "The values with the time of each, oldest first" },
      values: { type: "list", items: "$T", description: "The values alone" },
    },
    calls: { clear: { label: "Clear", control: true } },
  },
  {
    label: "Collect",
    category,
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
