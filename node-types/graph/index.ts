// Nodes that show something in their own way. How they look is in controls/.

import { defineNodeType } from "@mixion/sdk/node-type";
import { followSources, type GraphPorts } from "./follow";

const POINTS = { type: "list", items: { type: "struct", fields: { time: "time", value: "number" } } } as const;

const Graph = defineNodeType(
  {
    name: "graph.Graph",
    version: 1,
    description: "Draws a line for each number that is linked to it, with what it was earlier if somebody knows. It can also draw a list",
    icon: "chart-line",
    ins: {
      numbers: {
        type: "number",
        multi: true,
        default: 0,
        description: "Numbers that change. Each link gets a line with a name and a colour",
      },
      hours: {
        type: "number",
        unit: "h",
        min: 0.01,
        default: 24,
        setting: true,
        description: "How far back the lines of numbers begin",
      },
      points: { ...POINTS, default: [], description: "A list of numbers with the time of each, such as from Collect" },
      values: {
        type: "list",
        items: "number",
        default: [],
        description: "Numbers without times, with the same distance between them. Used if there is nothing else",
      },
      steps: {
        type: "boolean",
        default: true,
        setting: true,
        label: "In steps",
        description: "Each value is true until the next one. Otherwise, the line goes straight from one to the next",
      },
    },
    outs: {
      lines: {
        type: "map",
        default: {},
        detail: true,
        persist: false,
        description: "What is drawn of the numbers, by what is linked",
        items: {
          type: "struct",
          fields: {
            name: "string",
            unit: "string",
            order: "integer",
            live: "boolean",
            parts: { type: "list", items: { type: "struct", fields: { points: POINTS, to: "time" } } },
          },
        },
      },
    },
  },
  {
    label: "Graph",
    category: "Display",
    run: (node, { hub }) => followSources(node as unknown as GraphPorts, hub),
  },
);

export default [Graph];
