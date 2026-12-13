import { expect, test } from "bun:test";
import { STANDARD_TYPES, TypeRegistry } from "@mixion/core";
import type { ObjectItem } from "@mixion/ui/lists";
import { parseLabels, recordablePorts, recordedPorts } from "../web/logic";

const types = new TypeRegistry();
const item = (id: string, type: string, recorded: string[]) =>
  ({ descriptor: { id, name: id.split("/")[1], type, labels: { room: "hall" }, recorded } }) as unknown as ObjectItem;

test("lists the ports with history", () => {
  expect(STANDARD_TYPES.length).toBeGreaterThan(0);
  const objects = [
    item("a/lamp", "Lamp@1", ["events.overheated", "outs.on"]),
    item("a/attic", "TemperatureSensor@1", ["outs.temperature"]),
    item("a/none", "Lamp@1", []),
    item("a/old", "Lamp@1", ["outs.gone"]),
  ];
  const find = (search: string) => recordedPorts(objects, (id) => types.get(id), search).map(({ ref }) => ref);
  expect(find("")).toEqual(["a/attic#outs.temperature", "a/lamp#events.overheated", "a/lamp#outs.on"]);
  expect(find("hall lamp on")).toEqual(["a/lamp#outs.on"]);
});

test("streams and calls cannot be recorded", () => {
  expect(recordablePorts(types.get("AudioSource@1")!)).toEqual([]);
  expect(recordablePorts(types.get("Lamp@1")!)).toEqual([
    "outs.on",
    "outs.brightness",
    "events.overheated",
    "ins.on",
    "ins.brightness",
  ]);
});

test("labels are written as text", () => {
  expect(parseLabels(" room: hall, floor=2 ")).toEqual({ room: "hall", floor: "2" });
  expect(parseLabels("")).toEqual({});
  expect(() => parseLabels("hall")).toThrow('Write a label as "room: hall"');
});
