// What a tile shows of an object, and the free layout (DESIGN 14.16).

import { expect, test } from "bun:test";
import { type TypeDef, TypeRegistry } from "@mixion/core";
import { boxBelow, fitBox, flowPorts, gridOf, mainPorts, numberOuts, readFree, suggest } from "../shared/tiles";

const registry = new TypeRegistry();
const typeOf = (id: string) => registry.get(id)!;
const MODE = { type: "enum", options: ["Home", "Away"] } as const;
const OURS: TypeDef[] = [
  {
    name: "acme.Blind",
    version: 1,
    ins: { speed: { type: "number", min: 0, max: 5, setting: true }, position: { type: "number", min: 0, max: 100 } },
    outs: { position: "number" },
  },
  { name: "acme.Button", version: 1, events: { pressed: {} }, calls: { press: {} } },
  { name: "acme.Mode", version: 1, ins: { value: MODE }, outs: { value: MODE } },
  {
    name: "acme.Weather",
    version: 1,
    outs: { forecast: "text", since: { type: "time", detail: true }, humidity: "number", temperature: "number" },
  },
];
OURS.push({ name: "acme.Camera", version: 1, outs: { online: "boolean", video: "video", frames: "integer" } });
for (const type of OURS) registry.define(type);

test("a tile shows what people use most", () => {
  expect(mainPorts(typeOf("Lamp@1"))).toEqual({ toggle: "on", set: "brightness" });
  expect(mainPorts(typeOf("acme.Blind@1"))).toEqual({ set: "position" });
  expect(mainPorts(typeOf("acme.Button@1"))).toEqual({ press: "press" });
  expect(mainPorts(typeOf("acme.Mode@1"))).toEqual({ set: "value" });
  expect(mainPorts(typeOf("acme.Weather@1"))).toEqual({ show: "temperature" });
});

test("an object gets the tile that fits its type", () => {
  expect(suggest(typeOf("acme.Weather@1"), false)).toMatchObject({ kind: "value", port: "outs.temperature" });
  expect(suggest(typeOf("acme.Weather@1"), true).kind).toBe("area");
  expect(suggest(typeOf("acme.Camera@1"), false)).toMatchObject({ kind: "value", port: "outs.video" });
  expect(numberOuts(typeOf("acme.Camera@1")).map(([name]) => name)).toEqual(["frames"]);
  expect(suggest(typeOf("Scenes@1"), false).kind).toBe("scenes");
  expect(suggest(typeOf("Agent@1"), false).kind).toBe("talk");
  expect(suggest(typeOf("Lamp@1"), false).kind).toBe("object");
});

test("a grid can become a free layout, and a free one a grid for a phone", () => {
  const grid = { a: { x: 0, y: 0, w: 6, h: 2 }, b: { x: 6, y: 0, w: 3, h: 2 } };
  const free = readFree(["a", "b"], { b: [700, 400, 300, 100] }, grid);
  expect(free.a).toEqual({ x: 0, y: 0, w: 540, h: 140 });
  expect(free.b).toEqual({ x: 700, y: 400, w: 300, h: 100 });
  expect(gridOf(readFree(["a", "b"], {}, grid))).toEqual(grid);
  expect(boxBelow(free, grid.b)).toEqual({ x: 0, y: 512, w: 264, h: 140 });
  expect(fitBox({ x: -5, y: Number.NaN, w: 1, h: 99 })).toEqual({ x: 0, y: 0, w: 120, h: 100 });
});

test("only buttons and texts are ports of the dashboard", () => {
  const ports = flowPorts({
    a: { kind: "button", port: "events.goodNight", name: " Good night " },
    b: { kind: "text", port: "ins.message" },
    same: { kind: "button", port: "events.goodNight", name: "Another" },
    taken: { kind: "text", port: "ins.press" },
    wrongSide: { kind: "text", port: "events.x" },
    odd: { kind: "button", port: "events.a b" },
    none: { kind: "button" },
    lamp: { kind: "value", object: "a/lamp", port: "outs.on" },
  });
  expect(ports).toEqual({ events: { goodNight: { label: "Good night" } }, ins: { message: { type: "any", label: "message", default: "" } } });
});
