import { defineNodeType } from "@mixion/sdk/node-type";

const category = "Math";

const Compare = defineNodeType(
  {
    name: "math.Compare",
    version: 1,
    description: "Compares a number with a limit",
    icon: "greater-than",
    ins: {
      value: { type: "number", description: "The number to compare" },
      is: { type: "enum", options: ["above", "at least", "below", "at most"], default: "above", setting: true, description: "How it is compared with the limit" },
      limit: { type: "number", default: 0, setting: true, description: "What it is compared with" },
    },
    outs: { output: { type: "boolean", description: "On while it is true, such as while the value is above the limit" } },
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

const Scale = defineNodeType(
  {
    name: "math.Scale",
    version: 1,
    description: "Moves a number from one range to another, such as 0–1023 to 0–100",
    icon: "ruler",
    ins: {
      input: { type: "number", description: "The number to move" },
      fromMin: { type: "number", default: 0, setting: true, description: "The lowest number that comes in" },
      fromMax: { type: "number", default: 100, setting: true, description: "The highest number that comes in" },
      toMin: { type: "number", default: 0, setting: true, description: "What the lowest number becomes" },
      toMax: { type: "number", default: 1, setting: true, description: "What the highest number becomes. It may be lower than the other" },
      limit: { type: "boolean", default: true, setting: true, description: "Never go outside the new range" },
    },
    outs: { output: { type: "number", description: "The number in the new range" } },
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
