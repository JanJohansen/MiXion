// Flows in files, and what an import works out (DESIGN 11.3).

import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CAMERA } from "@mixion/connector-cameras/types";
import { POWER_SYSTEM, PRICE_AREA } from "@mixion/connector-energinet/types";
import { TYPES as HOME } from "@mixion/connector-homeassistant/types";
import { TypeRegistry } from "@mixion/core";
import ai from "@mixion/node-types-ai";
import graph from "@mixion/node-types-graph";
import logic from "@mixion/node-types-logic";
import time from "@mixion/node-types-time";
import video from "@mixion/node-types-video";
import { checkFlow, type FlowContent, type Surroundings } from "../shared/flow";
import {
  codeTypesIn,
  contentOf,
  devicesIn,
  fits,
  type FlowFile,
  type KnownCode,
  missingTypes,
  planCode,
  pluginsFor,
  readFlowFile,
  replaceInFlow,
  writeFlowFile,
} from "../web/files";

const registry = new TypeRegistry();
for (const { type } of logic) registry.define(type);
registry.define({ name: "x.Sensor", version: 1, outs: { on: "number" } });
const OBJECTS: Record<string, string> = { mine: "Lamp@1", plug: "Switchable@1", sensor: "x.Sensor@1" };
const around: Surroundings = {
  type: (id) => registry.get(id),
  typeOfObject: (id) => OBJECTS[id],
  isOffered: (type) => logic.some(({ type: { name, version } }) => `${name}@${version}` === type),
  isA: (id, ancestor) => registry.isA(id, ancestor),
};

const DRAFT: FlowContent = {
  nodes: {
    lamp: { object: "theirs" },
    not: { create: "logic.Not@1" },
    sum: { create: "function.Sum@2", ins: { a: 1 } },
    radio: { create: "radio.Play@1" },
  },
  links: { l1: { from: "not.output", to: "lamp.on" } },
  layout: { lamp: [1, 2] },
};
const code = (text: string) => contentOf({ ins: { a: "number" }, outs: { output: "number" }, code: text });
const FILE: FlowFile = {
  name: "Hall",
  draft: DRAFT,
  devices: { theirs: { name: "Their lamp", type: "Lamp@1" } },
  plugins: [{ title: "Radio", repository: "https://example.com/radio.git", types: ["radio.Play@1"] }],
  code: { "function.Sum@2": code("return 2") },
};

test("a flow can be written to a file and read again", () => {
  expect(readFlowFile(writeFlowFile(FILE))).toEqual(FILE);
  expect(codeTypesIn(DRAFT)).toEqual(["function.Sum@2"]);
  expect(devicesIn(DRAFT)).toEqual(["theirs"]);
  // Everything but the draft may be left out.
  const short = '{"mixion":"flow","version":3,"name":"Short","draft":{"nodes":{}}}';
  expect(readFlowFile(short)).toEqual({ name: "Short", draft: { nodes: {} }, devices: {}, plugins: [], code: {} });
});

test("a file that is something else, or that has been changed, is refused", () => {
  for (const text of ["", "null", "[]", "{}", '{"mixion":"flow"}']) {
    expect(() => readFlowFile(text)).toThrow("does not contain a flow");
  }
  expect(() => readFlowFile('{"mixion":"flow","version":4,"draft":{}}')).toThrow("newer version");
  // Its names are the old ones, and the command gives it the new ones.
  for (const version of [1, 2]) {
    expect(() => readFlowFile(JSON.stringify({ mixion: "flow", version, draft: {} }))).toThrow("bun mixion convert <file>");
  }
  for (const change of [
    { draft: { nodes: [] } },
    { draft: { nodes: { a: null } } },
    { draft: { links: { a: 1 } } },
    { devices: { a: { name: 1, type: "x" } } },
    { plugins: [{ title: "x" }] },
    { code: { "logic.Not@1": code("") } },
    { code: { "function.__proto__@1": code("") } },
    { code: { "function.A@1": { code: 7 } } },
    { code: { "function.A@1": { code: "", ins: [] } } },
  ]) {
    expect(() => readFlowFile(JSON.stringify({ mixion: "flow", version: 3, name: "x", draft: {}, ...change }))).toThrow(
      "damaged",
    );
  }
  // The address becomes a part of a command that somebody may copy.
  for (const repository of ["https://x.y/a; rm -rf /", "javascript:alert(1)", "https://x.y/$(id)", "--help"]) {
    const file = { ...FILE, plugins: [{ title: "x", repository, types: [] }] };
    expect(readFlowFile(writeFlowFile(file)).plugins[0]!.repository).toBe("");
  }
});

test("the file tells which plugins the flow needs", () => {
  const plugin = { title: "Radio", repository: "https://example.com/radio", isOwn: false, parts: ["nodeTypes"] };
  const others = {
    logic: { ...plugin, isOwn: true },
    unused: plugin,
    not: { ...plugin, parts: ["web"] },
  };
  expect(pluginsFor(DRAFT, { radio: plugin, ...others })).toEqual([
    { title: "Radio", repository: "https://example.com/radio", types: ["radio.Play@1"] },
  ]);
  expect(missingTypes(FILE, around)).toEqual(["radio.Play@1"]);
  expect(missingTypes({ ...FILE, code: {} }, around)).toEqual(["function.Sum@2", "radio.Play@1"]);
});

test("code is compared with what the hub has", () => {
  const known = (versions: Record<string, string>, name = "Sum", kind: "function" | "script" = "function"): KnownCode => {
    const contents = Object.entries(versions).map(([version, text]) => [version, code(text)]);
    return [{ kind, name, versions: Object.fromEntries(contents) }];
  };
  const plan = (own: KnownCode, file = FILE.code) =>
    planCode(file, own).map(({ state, freeName, canExtend, versions }) => [
      state, freeName, canExtend, ...versions.map(({ same }) => same),
    ]);
  expect(plan([])).toEqual([["new", "Sum2", false, undefined]]);
  expect(plan(known({ 1: "return 1" }))).toEqual([["taken", "Sum2", true, undefined]]);
  // The same code, whatever its version is, or the name that it got in an earlier import.
  expect(plan(known({ 1: "return 1", 7: "return 2" }))).toEqual([["same", "Sum2", true, "function.Sum@7"]]);
  const [sum] = known({ 7: "return 2" });
  const other = { ...sum!, versions: { "7": { ...code("return 2"), icon: "plus" } } };
  expect(plan([other])).toEqual([["same", "Sum2", true, "function.Sum@7"]]); // also with another icon
  expect(plan([...known({ 1: "return 1" }), ...known({ 3: "return 2" }, "Sum2")])).toEqual([
    ["same", "Sum3", true, "function.Sum2@3"],
  ]);
  // A script has the name, so it cannot be a version of that.
  expect(plan(known({ 1: "return 2" }, "Sum", "script"))).toEqual([["taken", "Sum2", false, undefined]]);
  // Versions are added in the order in which they were made.
  const both = { "function.Sum@10": code("return 10"), "function.Sum@9": code("return 9") };
  expect(planCode(both, []).map(({ versions }) => versions.map(({ type }) => type))).toEqual([
    ["function.Sum@9", "function.Sum@10"],
  ]);
  const names = (file: typeof FILE.code, own: KnownCode) =>
    planCode(file, own).map(({ state, name, freeName }) => [state, name, freeName]);
  // Nothing gets the name of something else in the file.
  expect(names({ "function.A@1": code("1"), "function.A2@1": code("2") }, known({ 1: "x" }, "A"))).toEqual([
    ["taken", "A", "A3"],
    ["new", "A2", "A22"],
  ]);
  // Names that were allowed earlier are kept only where they are already.
  const old = { "script.my-light@1": code("1") };
  expect(names(old, [])).toEqual([["new", "Mylight", "Mylight2"]]);
  expect(names(old, known({ 1: "1" }, "my-light", "script"))).toEqual([["same", "my-light", "Mylight2"]]);
  expect(names({ ...old, "function.Mylight@1": code("2") }, [])).toEqual([
    ["new", "Mylight", "Mylight2"],
    ["taken", "Mylight", "Mylight3"],
  ]);
});

test("a device is replaced by one that fits the links", () => {
  expect(fits(DRAFT, "theirs", "mine", around)).toBeTrue();
  expect(fits(DRAFT, "theirs", "plug", around)).toBeTrue();
  expect(fits(DRAFT, "theirs", "sensor", around)).toBeFalse();
  expect(fits(DRAFT, "theirs", "nothing", around)).toBeFalse();
  const draft = replaceInFlow(DRAFT, new Map([["function.Sum@2", "function.Sum2@1"]]), new Map([["theirs", "mine"]]));
  expect(draft.nodes!.lamp).toEqual({ object: "mine" });
  expect(draft.nodes!.sum).toEqual({ create: "function.Sum2@1", ins: { a: 1 } });
  expect([draft.links, draft.layout, draft.nodes!.not]).toEqual([DRAFT.links, DRAFT.layout, DRAFT.nodes!.not]);
});

test("the flows in examples can be imported and have no problems", () => {
  const folder = join(import.meta.dir, "../../../examples/flows");
  const standard = new TypeRegistry();
  for (const { type } of [...ai, ...graph, ...logic, ...time, ...video]) standard.define(type);
  for (const type of [...HOME, CAMERA, PRICE_AREA, POWER_SYSTEM]) standard.define(type);
  standard.define({ name: "basic.Harness", version: 1, extends: "Harness@1" });
  const names = readdirSync(folder);
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    const { draft, devices, ...file } = readFlowFile(readFileSync(join(folder, name), "utf8"));
    const own: Surroundings = {
      type: (id) => standard.get(id),
      typeOfObject: (id) => devices[id]?.type,
      isOffered: (type) => standard.get(type) !== undefined,
      isA: (id, ancestor) => standard.isA(id, ancestor),
    };
    expect(checkFlow(draft, own)).toEqual({});
    expect(file.code).toEqual({});
  }
});
