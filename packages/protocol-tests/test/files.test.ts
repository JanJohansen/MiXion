import { expect, test } from "bun:test";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const files = ["updates.json", "history.json", "frames.json", "sounds.json", "pictures.json", ...new Bun.Glob("types/*.json").scanSync(root)];

test("there are test files", () => expect(files.length).toBeGreaterThan(1));

test.each(files)("%s has cases with unique names", async (file) => {
  const content = await Bun.file(join(root, file)).json();
  const names = (content.cases ?? content).map((item: { name: string }) => item.name);
  expect(names).not.toContain(undefined);
  expect(new Set(names).size).toBe(names.length);
});
