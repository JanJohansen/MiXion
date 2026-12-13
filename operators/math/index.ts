import { defineOperator } from "@mixion/sdk/operator";

const category = "Math";

const Compare = defineOperator(
  {
    name: "math.Compare",
    version: 1,
    description: "Compares a number with a limit",
    ins: {
      value: "number",
      is: { type: "enum", options: ["above", "at least", "below", "at most"], default: "above", setting: true },
      limit: { type: "number", default: 0, setting: true },
    },
    outs: { output: "boolean" },
  },
  {
    label: "Compare",
    category,
    compute: ({ value, is, limit }) => ({
      output:
        is === "above"
          ? value > limit
          : is === "at least"
            ? value >= limit
            : is === "below"
              ? value < limit
              : value <= limit,
    }),
  },
);

const Scale = defineOperator(
  {
    name: "math.Scale",
    version: 1,
    description: "Moves a number from one range to another, such as 0–1023 to 0–100",
    ins: {
      input: "number",
      fromMin: { type: "number", default: 0, setting: true },
      fromMax: { type: "number", default: 100, setting: true },
      toMin: { type: "number", default: 0, setting: true },
      toMax: { type: "number", default: 1, setting: true },
      limit: { type: "boolean", default: true, setting: true, description: "Never go outside the new range" },
    },
    outs: { output: "number" },
  },
  {
    label: "Scale",
    category,
    compute({ input, fromMin, fromMax, toMin, toMax, limit }) {
      if (fromMin === fromMax) return { output: null };
      const output = toMin + ((input - fromMin) / (fromMax - fromMin)) * (toMax - toMin);
      const [low, high] = toMin < toMax ? [toMin, toMax] : [toMax, toMin];
      return { output: limit ? Math.min(high, Math.max(low, output)) : output };
    },
  },
);

export default [Compare, Scale];
