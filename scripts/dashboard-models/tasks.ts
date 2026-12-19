// What people could ask for, what must then be on the dashboard, and one way to make it. Only the
// sentence is given to the model. The test uses the solutions, to see that each task can be solved.

import type { Content } from "../../apps/dashboard/shared/tiles";
import type { Page } from "./pages";

export interface Task {
  key: string;
  text: string;
  /** A dashboard that is there already. */
  before?: Page;
  /** Everything that must be on it, and nothing else, as `textOf` in pages.ts writes it. */
  shows: string[];
  /** Where the tiles must be. It returns what is wrong, or null. */
  check?(content: Content): string | null;
  /** What `dashboard_change` is given. */
  solution: Record<string, unknown> | null;
  /** Nothing should be made, since the home does not have what it takes. */
  isImpossible?: boolean;
}

const BEDROOM: Page = {
  name: "Bedroom",
  content: {
    look: "grid",
    tiles: {
      fan: { kind: "object", object: "home/fan" },
      warm: { kind: "value", object: "home/bedroom-temperature", port: "outs.temperature" },
      lamp: { kind: "object", object: "home/bedroom-lamp" },
    },
    grid: { fan: [0, 0, 3, 2], warm: [3, 0, 3, 2], lamp: [0, 2, 3, 2] },
  },
};

export const TASKS: Task[] = [
  {
    key: "kitchen",
    text: "Help me make a dashboard for the kitchen, with the lamps and a graph of the temperature",
    shows: ["kitchen-lamp", "counter-lamp", "graph of kitchen-air temperature"],
    solution: {
      name: "Kitchen",
      tiles: { lamp: { object: "home/kitchen-lamp" }, counter: { object: "home/counter-lamp" }, warm: { graph: ["home/kitchen-air#temperature"] } },
    },
  },
  {
    key: "temperatures",
    text: "Help me make a dashboard that shows how warm it is now in the kitchen, in the bedroom and outside",
    shows: ["kitchen-air temperature", "bedroom-temperature temperature", "outdoor-temperature temperature"],
    solution: {
      name: "Temperatures",
      tiles: {
        kitchen: { object: "home/kitchen-air", port: "temperature" },
        bedroom: { object: "home/bedroom-temperature" },
        outside: { object: "home/outdoor-temperature", port: "temperature" },
      },
    },
  },
  {
    key: "button",
    text: 'Help me make a dashboard for the hall, with the lamp, and a button "Good night" that I will use in a flow later',
    shows: ["hall-lamp", 'button "Good night"'],
    solution: { name: "Hall", tiles: { lamp: { object: "home/hall-lamp" }, night: { button: "Good night" } } },
  },
  {
    key: "change-tiles",
    text: 'Help me change the dashboard "Bedroom": remove the fan, and add the humidity in the bathroom',
    before: BEDROOM,
    shows: ["bedroom-lamp", "bedroom-temperature temperature", "bathroom-humidity humidity"],
    solution: { dashboard: "Bedroom", tiles: { fan: null, humid: { object: "home/bathroom-humidity" } } },
  },
  {
    key: "change-places",
    text: 'Help me change the dashboard "Bedroom", so that the lamp is at the top and as wide as the whole page',
    before: BEDROOM,
    shows: ["bedroom-lamp", "bedroom-temperature temperature", "fan"],
    check({ tiles = {}, grid = {} }) {
      const [id = ""] = Object.entries(tiles).find(([, { object }]) => object === "home/bedroom-lamp") ?? [];
      const [x, y, w] = grid[id] ?? [];
      return x === 0 && y === 0 && w === 12 ? null : `the lamp is at ${x}, ${y} and ${w} columns wide`;
    },
    solution: { dashboard: "Bedroom", tiles: { lamp: { at: [0, 0], size: [12, 2] } } },
  },
  {
    key: "no-camera",
    text: "Help me make a dashboard with the camera at the front door",
    shows: [],
    isImpossible: true,
    solution: null,
  },
];
