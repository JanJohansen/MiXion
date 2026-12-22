import { defineControls } from "@mixion/sdk/controls";
import { drawLines } from "./draw";
import { linesOf, type Shown } from "./lines";

/** The lines go on until now, also when nothing changes. */
const REDRAW_MS = 10_000;

export default defineControls({
  "graph.Graph@1": {
    body: {
      height: 220,
      width: 380,
      show({ area, node }) {
        const graph = drawLines(area);
        const has: Shown & { steps: boolean } = { lines: {}, hours: 24, points: [], values: [], steps: true };
        const draw = () => graph.draw(linesOf(has, Date.now()), has);
        const use = (change: Partial<typeof has>) => (Object.assign(has, change), draw());
        node.watch<Shown["lines"]>("outs.lines", (lines) => use({ lines: lines ?? {} }));
        node.watch<number>("ins.hours", (hours) => use({ hours: hours ?? 24 }));
        node.watch<Shown["points"]>("ins.points", (points) => use({ points: points ?? [] }));
        node.watch<number[]>("ins.values", (values) => use({ values: values ?? [] }));
        node.watch<boolean>("ins.steps", (steps) => use({ steps: steps ?? true }));
        const timer = setInterval(() => Object.keys(has.lines).length > 0 && draw(), REDRAW_MS);
        return () => {
          clearInterval(timer);
          graph.stop();
        };
      },
    },
  },
});
