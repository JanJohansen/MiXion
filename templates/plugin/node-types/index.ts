// Nodes for the flow editor. They run in the flow server, so they can do everything it can.

import { defineNodeType } from "@mixion/sdk/node-type";

const Average = defineNodeType(
  {
    name: "example.Average",
    version: 1,
    description: "The average of all numbers that are linked to it",
    icon: "math-operations",
    ins: { input: { type: "number", multi: true, description: "Any number of links" } },
    outs: { output: { type: "number", description: "Their average" } },
  },
  {
    label: "Average",
    category: "Example",
    compute: ({ input }) => ({ output: input.reduce((sum, value) => sum + value, 0) / input.length }),
  },
);

export default [Average];
