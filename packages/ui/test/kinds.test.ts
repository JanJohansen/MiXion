import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { STANDARD_TYPES } from "@mixion/core";
import { iconOf, type Kind, kindOf } from "../src/kinds";

const type = (id: string, ...parents: string[]) => ({ id, lineage: [id, ...parents] });

test("a kind comes from the category, and what nobody offers to make is a device", () => {
  expect(kindOf(type("time.Delay@1"), "Time")).toBe("time");
  expect(kindOf(type("math.Scale@1"), "Values")).toBe("logic");
  expect(kindOf(type("function.Sum@1"), "Functions")).toBe("own");
  expect(kindOf(type("shared.Home@1"))).toBe("shared");
  expect(kindOf(type("seppia.Server@2", "ModelProvider@1"))).toBe("ai");
  expect(kindOf(type("homeassistant.Lock@1"))).toBe("device");
  expect(kindOf(type("example.Average@1"), "Example")).toBe("logic"); // of a plugin
  expect(kindOf(undefined)).toBe("device");
});

test("all icons that are used are in Phosphor", () => {
  const host = createRequire(join(import.meta.dir, "../../host/package.json"));
  const folder = join(dirname(host.resolve("@phosphor-icons/core")), "../assets/regular");
  const kinds: Kind[] = ["device", "time", "logic", "ai", "display", "shared", "own"];
  const names = [...STANDARD_TYPES.map((type) => ("icon" in type ? type.icon : "")), ...kinds.map((kind) => iconOf(undefined, kind))];
  expect(names.filter((name) => name && !existsSync(join(folder, `${name}.svg`)))).toEqual([]);
});
