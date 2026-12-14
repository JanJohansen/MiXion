// Nodes that show something in their own way. How they look is in controls/.

import { defineOperator } from "@mixion/sdk/operator";

const Graph = defineOperator(
  {
    name: "graph.Graph",
    version: 1,
    description: "Draws a line through numbers. Collect can make the list from one value that changes",
    ins: {
      points: {
        type: "list",
        items: { type: "struct", fields: { time: "time", value: "number" } },
        default: [],
        description: "Numbers with the time of each",
      },
      values: {
        type: "list",
        items: "number",
        default: [],
        description: "Numbers without times, with the same distance between them. Used if there are no points",
      },
      steps: {
        type: "boolean",
        default: true,
        setting: true,
        label: "In steps",
        description: "Each value is true until the next one. Otherwise, the line goes straight from one to the next",
      },
    },
  },
  // It remembers nothing. The page draws what its ins have.
  { label: "Graph", category: "Show", run: () => {} },
);

export default [Graph];
