<script setup lang="ts">
// A graph without a flow. It is the same program as in the node Graph (DESIGN 11.8), but it runs in
// the page, and follows the ports that the tile has.
import { drawLines } from "@mixion/node-types-graph/draw";
import { followSources, type GraphPorts, type SentLine } from "@mixion/node-types-graph/follow";
import { linesOf } from "@mixion/node-types-graph/lines";
import { whileSeen } from "@mixion/sdk/controls";
import { useHub } from "@mixion/sdk/vue";
import { ref, watch } from "vue";

const props = defineProps<{ ports: string[]; hours: number }>();
const hub = useHub();
const area = ref<HTMLElement>();
/** The lines go on until now, also when nothing changes. */
const REDRAW_MS = 10_000;

function show(area: HTMLElement, ports: string[], hours: number): () => void {
  const graph = drawLines(area);
  let lines: Record<string, SentLine> = {};
  const draw = () => graph.draw(linesOf({ lines, hours, points: [], values: [] }, Date.now()), { steps: true });
  draw();

  const sources = new Map<string, { value: number | null; stale: boolean }>();
  let update = () => {};
  const stops = ports.map((ref) => {
    const [id = "", port = ""] = ref.split("#");
    sources.set(ref, { value: null, stale: true });
    const out = hub.object(id).port(port as "outs.temperature");
    return out.subscribe((value, { stale }) => {
      sources.set(ref, { value: typeof value === "number" ? value : null, stale });
      update();
    });
  });
  const never = () => () => {};
  const node = {
    ins: {
      numbers: { sources, onUpdate: (listener: () => void) => ((update = listener), () => {}) },
      hours: { value: hours, onUpdate: never },
    },
    outs: {
      lines: {
        set: (sent: Record<string, SentLine>) => ((lines = sent), draw()),
        onDemand: (listener: (demand: { active: boolean }) => void) => {
          const stop = whileSeen(area, (active) => listener({ active }));
          stops.push(stop);
          return stop;
        },
      },
    },
  };
  stops.push(followSources(node as unknown as GraphPorts, hub));
  const timer = setInterval(draw, REDRAW_MS);
  return () => {
    clearInterval(timer);
    for (const stop of stops) stop();
    graph.stop();
    area.replaceChildren();
  };
}
watch(
  // As text, since each change of the dashboard gives a new list.
  [area, () => JSON.stringify(props.ports), () => props.hours],
  ([area, ports, hours], _, onCleanup) => {
    if (area) onCleanup(show(area, JSON.parse(ports) as string[], hours));
  },
  { flush: "post" },
);
</script>

<template>
  <div ref="area" class="graph" />
</template>

<style scoped>
.graph {
  position: relative;
  flex: 1;
  min-height: 0;
  margin: 0 -0.5rem -0.4rem;
  overflow: hidden;
}
</style>
