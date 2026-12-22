import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findViolations } from "./check-boundaries";

let root: string;

const write = (path: string, content: string | object) =>
  Bun.write(join(root, path), typeof content === "string" ? content : JSON.stringify(content));

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "mixion-"));
  await write("apps/flow/package.json", { name: "@mixion/flow" });
  await write("node-types/math/package.json", { name: "@mixion/node-types-math" });
  await write("packages/core/package.json", { name: "@mixion/core" });
  await write("packages/hub/package.json", {
    name: "@mixion/hub",
    dependencies: { "@mixion/core": "workspace:*" },
  });
  await write("packages/hub/src/index.ts", `import { a } from "@mixion/core";\nimport "./b";`);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("packages may depend on each other", () => {
  expect(findViolations(root)).toEqual([]);
});

test("apps may depend on packages", async () => {
  await write("apps/flow/src/index.ts", `import { a } from "@mixion/core";`);
  expect(findViolations(root)).toEqual([]);
});

test.each(["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"])(
  "an app in %s is refused",
  async (field) => {
    await write("packages/hub/package.json", { [field]: { "@mixion/flow": "workspace:*" } });
    expect(findViolations(root)).toEqual(["packages/hub/package.json depends on @mixion/flow"]);
  },
);

test.each(["file:../../apps/flow", "workspace:@mixion/flow@*"])(
  "an app under another name is refused: %s",
  async (version) => {
    await write("packages/hub/package.json", { dependencies: { other: version } });
    expect(findViolations(root)).toEqual(["packages/hub/package.json depends on other"]);
  },
);

test.each([
  [`import { a } from "@mixion/flow";`, "@mixion/flow"],
  [`import type { A } from "@mixion/flow/types";`, "@mixion/flow/types"],
  [`import {\n  a,\n} from "@mixion/node-types-math";`, "@mixion/node-types-math"],
  [`export * from "../../../apps/flow/src";`, "../../../apps/flow/src"],
  [`const a = await import("@mixion/flow");`, "@mixion/flow"],
  [`const a = require("@mixion/flow");`, "@mixion/flow"],
])("refused: %s", async (source, target) => {
  await write("packages/hub/src/index.ts", source);
  expect(findViolations(root)).toEqual([`packages/hub/src/index.ts depends on ${target}`]);
});
