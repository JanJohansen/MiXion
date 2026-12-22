// Draws lines with D3. The colours are those of the page, so it follows light and dark.

import { axisBottom, axisLeft } from "d3-axis";
import { scaleLinear, scaleTime } from "d3-scale";
import { select } from "d3-selection";
import { curveLinear, curveStepAfter, line as lineOf } from "d3-shape";
import { fewTicks, latestOf, type Line, numberText, type Place, pointAt, rangeOf, stopsOf, textOf, timeText } from "./lines";

/** In this order, neighbours can also be told apart by people who are colour-blind. */
const COLORS = [
  "var(--accent)",
  "light-dark(#f47230, #e76624)",
  "light-dark(#00b894, #00a888)",
  "light-dark(#f2a600, #d28e05)",
  "light-dark(#ee7fac, #e24d8b)",
  "light-dark(#008a17, #0aac23)",
  "light-dark(#6a4ce2, #9887ef)",
  "light-dark(#ec4647, #eb6263)",
];
/** The same colour twice would be wrong, so lines after those are grey. */
const colorOf = ({ order }: Line) => COLORS[order] ?? "var(--dim)";
const EDGE = { top: 8, right: 12, bottom: 20 };

const STYLE = `
  .mx-graph { display: block; outline-offset: -2px; touch-action: pan-y; }
  .mx-graph text { fill: var(--dim); font: 11px system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  .mx-graph .grid line { stroke: var(--line); }
  .mx-graph .domain, .mx-graph .below line { stroke: none; }
  .mx-graph .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .mx-graph .cross { stroke: var(--dim); }
  .mx-graph circle { stroke: var(--panel); stroke-width: 2; }
  .mx-graph-names { display: flex; flex-wrap: wrap; gap: 0 12px; max-height: 58px; overflow-y: auto; padding: 4px 12px 0;
    font-size: 12px; line-height: 18px; color: var(--dim); }
  .mx-graph-names:empty { display: none; }
  .mx-graph-names > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mx-graph-mark { display: inline-block; width: 10px; height: 10px; margin-right: 5px; border-radius: 3px; vertical-align: -1px; }
  .mx-graph-tip { position: absolute; padding: 2px 8px; font-size: 12px; line-height: 1.4; white-space: nowrap;
    pointer-events: none; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 6px; }
  .mx-graph-tip small { color: var(--dim); }
  .mx-graph-none { position: absolute; inset: 0; display: grid; place-content: center; font-size: 13px; color: var(--dim); }
`;

export function drawLines(area: HTMLElement) {
  const root = select(area);
  root.append("style").text(STYLE);
  const names = root.append("div").attr("class", "mx-graph-names");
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
    const isEmpty = lines.length === 0;
    // A number without a name, such as from Collect, needs no explanation.
    names
      .selectAll("span.name")
      .data(lines.some(({ name }) => name) ? lines : [])
      .join((enter) => {
        const name = enter.append("span").attr("class", "name");
        name.append("i").attr("class", "mx-graph-mark");
        name.append("span");
        return name;
      })
      .attr("title", (line) => textOf(line, latestOf(line)))
      .each(function (line) {
        select(this).select("i").style("background", colorOf(line));
        select(this).select("span").text(textOf(line, latestOf(line)));
      });
    const above = names.node()!.offsetHeight;
    const { clientWidth: width, clientHeight } = area;
    const height = clientHeight - above;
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

    const path = lineOf<Place>((place) => x(place.at), (place) => y(place.value!))
      .defined(({ value }) => value !== null)
      .curve(steps ? curveStepAfter : curveLinear);
    drawn
      .selectAll("path")
      .data(lines)
      .join("path")
      .attr("class", "line")
      .attr("stroke", colorOf)
      .attr("d", ({ points }) => path(points));
    const isOne = lines.length === 1;
    const latest = lines.map((line) => textOf(line, latestOf(line))).join(", ");
    svg.attr("aria-label", `Graph with ${isOne ? `${lines[0]!.points.length} values` : `${lines.length} lines`}. The latest is ${latest}`);

    // The latest has a dot, since nobody knows yet how long it will be true.
    const at = pointed;
    const marks = lines.flatMap((line) => {
      const place = at === null ? line.points.at(-1) : pointAt(line, at, steps);
      if (!place || place.value === null) return [];
      // Several lines are read at the same time, also if each of them changed at another one.
      const isHeld = at !== null && !isOne && steps && place.at <= at;
      return [{ at: isHeld ? at : place.at, value: place.value, line }];
    });
    const cross = at === null ? null : isOne ? (marks[0]?.at ?? null) : at;
    pointer
      .selectAll("line")
      .data(cross === null ? [] : [cross])
      .join("line")
      .attr("class", "cross")
      .attr("x1", (place) => x(place))
      .attr("x2", (place) => x(place))
      .attr("y1", EDGE.top)
      .attr("y2", height - EDGE.bottom);
    pointer
      .selectAll("circle")
      .data(marks)
      .join("circle")
      .attr("r", 4.5)
      .attr("fill", ({ line }) => colorOf(line))
      .attr("cx", (mark) => x(mark.at))
      .attr("cy", (mark) => y(mark.value));

    tip.style("display", cross === null || marks.length === 0 ? "none" : "block");
    if (cross === null) return;
    const place = x(cross);
    tip
      .style("top", `${above + 4}px`)
      .style("left", place > width / 2 ? "auto" : `${place + 10}px`)
      .style("right", place > width / 2 ? `${width - place + 10}px` : "auto");
    tip
      .selectAll("div")
      .data(marks)
      .join((enter) => {
        const row = enter.append("div");
        row.append("i").attr("class", "mx-graph-mark");
        row.append("span");
        return row;
      })
      .each(function ({ line, value }) {
        select(this).select("i").style("display", isOne ? "none" : "inline-block").style("background", colorOf(line));
        select(this).select("span").text(textOf(line, value));
      });
    // It comes last, also when a line has been added.
    tip
      .selectAll("small")
      .data([isTime ? new Date(cross).toLocaleString() : `number ${cross}`])
      .join("small")
      .text((text) => text)
      .raise();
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
      const stops = stopsOf(lines);
      if (!by || stops.length === 0) return;
      // The arrows move the node otherwise.
      event.preventDefault();
      event.stopPropagation();
      const now = pointed === null ? stops.length : Math.max(0, stops.findLastIndex((stop) => stop <= pointed!));
      point(stops[Math.min(stops.length - 1, Math.max(0, now + by))]!);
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
