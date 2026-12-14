// Draws lines with D3. The colours are those of the page, so it follows light and dark.

import { axisBottom, axisLeft } from "d3-axis";
import { scaleLinear, scaleTime } from "d3-scale";
import { select } from "d3-selection";
import { curveLinear, curveStepAfter, line as lineOf } from "d3-shape";
import { fewTicks, type Line, numberText, pointAt, rangeOf, timeText } from "./lines";

/** In a fixed order, so that a line keeps its colour when another one is added. */
const COLORS = ["var(--accent)", "light-dark(#f47230, #e76624)", "light-dark(#00b894, #00a888)", "light-dark(#f2a600, #d28e05)"];
const EDGE = { top: 8, right: 12, bottom: 20 };

const STYLE = `
  .mx-graph { display: block; outline-offset: -2px; touch-action: pan-y; }
  .mx-graph text { fill: var(--dim); font: 11px system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  .mx-graph .grid line { stroke: var(--line); }
  .mx-graph .domain, .mx-graph .below line { stroke: none; }
  .mx-graph .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .mx-graph .cross { stroke: var(--dim); }
  .mx-graph circle { stroke: var(--panel); stroke-width: 2; }
  .mx-graph-tip { position: absolute; top: 4px; padding: 2px 8px; font-size: 12px; line-height: 1.4; white-space: nowrap;
    pointer-events: none; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 6px; }
  .mx-graph-tip small { color: var(--dim); }
  .mx-graph-none { position: absolute; inset: 0; display: grid; place-content: center; font-size: 13px; color: var(--dim); }
`;

export function drawLines(area: HTMLElement) {
  const root = select(area);
  root.append("style").text(STYLE);
  const svg = root.append("svg").attr("class", "mx-graph").attr("role", "img").attr("tabindex", 0);
  const grid = svg.append("g").attr("class", "grid");
  const below = svg.append("g").attr("class", "below");
  const drawn = svg.append("g");
  const pointer = svg.append("g").attr("pointer-events", "none");
  const tip = root.append("div").attr("class", "mx-graph-tip").attr("role", "status").style("display", "none");
  const none = root.append("div").attr("class", "mx-graph-none").text("Nothing to show yet");

  let lines: Line[] = [];
  let steps = true;
  /** Where the pointer is, as a time or a place in the list. */
  let pointed: number | null = null;
  let toPlace = (_x: number): number => 0;

  function draw(): void {
    const { clientWidth: width, clientHeight: height } = area;
    const isEmpty = lines.length === 0;
    none.style("display", isEmpty ? "grid" : "none");
    svg.style("display", isEmpty ? "none" : "block").attr("width", width).attr("height", height);
    if (isEmpty || width === 0) {
      tip.style("display", "none");
      return;
    }
    const isTime = lines[0]!.isTime;
    const [from, to] = rangeOf(lines, "at");
    const y = scaleLinear(rangeOf(lines, "value"), [height - EDGE.bottom, EDGE.top]).nice(4);
    const ticks = y.ticks(4);
    const left = 14 + 6.5 * Math.max(...ticks.map((tick) => numberText(tick).length));
    const across: [number, number] = [left, width - EDGE.right];
    const x = isTime ? scaleTime([from, to], across) : scaleLinear([from, to], across);
    toPlace = (at) => Math.min(to, Math.max(from, Number(x.invert(at))));

    grid
      .attr("transform", `translate(${left},0)`)
      .call(axisLeft(y).tickValues(ticks).tickFormat((tick) => numberText(Number(tick))).tickSize(left - width + EDGE.right).tickPadding(6));
    const most = Math.max(2, Math.floor((width - left) / 75));
    const places = fewTicks(x.ticks(most).map(Number), most, isTime);
    const bottom = axisBottom(x as ReturnType<typeof scaleLinear<number, number>>)
      // Half of a text at the edge would be cut off.
      .tickValues(places.filter((place) => x(place) < width - 24))
      .tickSize(0)
      .tickPadding(8)
      .tickFormat((tick) => (isTime ? timeText(Number(tick), to - from) : String(tick)));
    below.attr("transform", `translate(0,${height - EDGE.bottom})`).call(bottom);

    const path = lineOf<Line["points"][number]>((point) => x(point.at), (point) => y(point.value)).curve(
      steps ? curveStepAfter : curveLinear,
    );
    drawn
      .selectAll("path")
      .data(lines)
      .join("path")
      .attr("class", "line")
      .attr("stroke", (_, index) => COLORS[index % COLORS.length]!)
      .attr("d", ({ points }) => path(points));
    const latest = lines.map(({ points }) => numberText(points.at(-1)!.value)).join(", ");
    svg.attr("aria-label", `Graph with ${lines[0]!.points.length} values. The latest is ${latest}`);

    // The latest has a dot, since nobody knows yet how long it will be true.
    const at = pointed;
    const marks = lines.flatMap((line, index) => {
      const point = at === null ? line.points.at(-1) : pointAt(line, at, steps);
      return point ? [{ ...point, name: line.name, color: COLORS[index % COLORS.length]! }] : [];
    });
    pointer
      .selectAll("line")
      .data(at === null ? [] : marks.slice(0, 1))
      .join("line")
      .attr("class", "cross")
      .attr("x1", (mark) => x(mark.at))
      .attr("x2", (mark) => x(mark.at))
      .attr("y1", EDGE.top)
      .attr("y2", height - EDGE.bottom);
    pointer
      .selectAll("circle")
      .data(marks)
      .join("circle")
      .attr("r", 4.5)
      .attr("fill", ({ color }) => color)
      .attr("cx", (mark) => x(mark.at))
      .attr("cy", (mark) => y(mark.value));

    const first = at === null ? undefined : marks[0];
    tip.style("display", first ? "block" : "none");
    if (!first) return;
    const place = x(first.at);
    tip
      .style("left", place > width / 2 ? "auto" : `${place + 10}px`)
      .style("right", place > width / 2 ? `${width - place + 10}px` : "auto");
    tip
      .selectAll("div")
      .data(marks)
      .join("div")
      .text(({ name, value }) => [numberText(value), name].filter(Boolean).join(" "));
    tip
      .selectAll("small")
      .data([isTime ? new Date(first.at).toLocaleString() : `number ${first.at}`])
      .join("small")
      .text((text) => text);
  }

  const point = (at: number | null) => {
    pointed = at;
    draw();
  };
  svg
    .on("pointermove pointerdown", (event: PointerEvent) => {
      const bounds = svg.node()!.getBoundingClientRect();
      // In a flow, the node can be larger or smaller than its own pixels.
      point(toPlace(((event.clientX - bounds.left) * area.clientWidth) / bounds.width));
    })
    .on("pointerleave blur", () => point(null))
    .on("keydown", (event: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      const points = lines[0]?.points;
      if (!by || !points) return;
      // The arrows move the node otherwise.
      event.preventDefault();
      event.stopPropagation();
      const now = pointed === null ? points.length : points.indexOf(pointAt(lines[0]!, pointed, steps)!);
      point(points[Math.min(points.length - 1, Math.max(0, now + by))]!.at);
    });
  const observer = new ResizeObserver(draw);
  observer.observe(area);

  return {
    draw(next: Line[], options: { steps: boolean }): void {
      lines = next;
      // Without times, there is nothing that a value could be true until.
      steps = options.steps && (next[0]?.isTime ?? true);
      draw();
    },
    stop: () => observer.disconnect(),
  };
}
