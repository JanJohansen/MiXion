// Compiles the template of each Vue component, as the build does. vue-tsc says nothing about a tag that is
// closed twice, and the page can then not be built.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Glob } from "bun";

const root = join(import.meta.dir, "..");
const { compileTemplate, parse } = createRequire(join(root, "packages/ui/package.json"))("vue/compiler-sfc");

test("every Vue component can be built", () => {
  const files = [...new Glob("{apps,connectors,node-types,packages,templates}/**/*.vue").scanSync(root)].filter((file) => !file.includes("node_modules"));
  expect(files.length).toBeGreaterThan(50);
  const wrong = files.flatMap((file) => {
    const { descriptor, errors } = parse(readFileSync(join(root, file), "utf8"), { filename: file });
    const { template } = descriptor;
    const more = errors.length === 0 && template ? compileTemplate({ source: template.content, filename: file, id: file }).errors : [];
    return [...errors, ...more].map((error: Error | string) => `${file}: ${typeof error === "string" ? error : error.message}`);
  });
  expect(wrong).toEqual([]);
});
