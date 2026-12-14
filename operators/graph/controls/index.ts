import { defineControls } from "@mixion/sdk/controls";
import { drawLines } from "./draw";
import { type Line, linesOf, type Point } from "./lines";

export default defineControls({
  "graph.Graph@1": {
    body: {
      height: 180,
      width: 380,
      show({ area, node }) {
        const graph = drawLines(area);
        const has: { points: Point[]; values: number[]; steps: boolean } = { points: [], values: [], steps: true };
        const draw = () => graph.draw(linesOf(has) satisfies Line[], has);
        node.watch<any>("ins.points", (points) => ((has.points = points ?? []), draw()));
        node.watch<number[]>("ins.values", (values) => ((has.values = values ?? []), draw()));
        node.watch<boolean>("ins.steps", (steps) => ((has.steps = steps ?? true), draw()));
        return graph.stop;
      },
    },
  },
});
