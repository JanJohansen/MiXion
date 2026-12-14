// Finding Seppia and its models, in folders made for the test.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import detect, { findModels, findProgram, usualFolders } from "../detect";
import { readModelFile } from "../gguf";

let root: string;
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "mixion-models-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, content: string | Buffer): string {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** The start of a .gguf file. Numbers are written as 32 bits, and lists have texts. */
function gguf(values: Record<string, string | number | string[]>, extra = 0): Buffer {
  const int = (value: number) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return bytes;
  };
  const long = (value: number) => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64LE(BigInt(value));
    return bytes;
  };
  const text = (value: string) => Buffer.concat([long(Buffer.byteLength(value)), Buffer.from(value)]);
  const parts = Object.entries(values).flatMap(([name, value]) => {
    if (typeof value === "string") return [text(name), int(8), text(value)];
    if (typeof value === "number") return [text(name), int(4), int(value)];
    return [text(name), int(9), int(8), long(value.length), ...value.map(text)];
  });
  return Buffer.concat([Buffer.from("GGUF"), int(3), long(0), long(Object.keys(values).length), ...parts, Buffer.alloc(extra)]);
}
const model = (architecture: string, context = 1000, extra = 0) =>
  gguf({ "general.architecture": architecture, "general.type": "model", [`${architecture}.context_length`]: context }, extra);

test("a model file tells its kind and its longest conversation", () => {
  expect(readModelFile(write("a.gguf", model("qwen4exp", 256000)))).toEqual({ architecture: "qwen4exp", context: 256000 });
  // What is needed can come after long lists, which are larger than what is read at a time.
  const words = Array.from({ length: 200_000 }, (_, i) => `word ${i}`);
  const late = gguf({ "general.architecture": "x", words, "x.context_length": 5 });
  expect(late.length).toBeGreaterThan(2 << 20);
  expect(readModelFile(write("late.gguf", late))).toEqual({ architecture: "x", context: 5 });

  for (const [name, content] of Object.entries({
    other: "not a model at all",
    empty: "",
    half: model("qwen4exp").subarray(0, 60),
    pictures: gguf({ "general.architecture": "clip", "general.type": "mmproj", "clip.context_length": 5 }),
    part: gguf({ "split.no": 1 }),
    strange: Buffer.concat([Buffer.from("GGUF"), Buffer.alloc(60, 255)]),
  })) {
    expect([name, readModelFile(write(`${name}.gguf`, content))]).toEqual([name, null]);
  }
});

test("models are found once, with those that Seppia is known to run first", () => {
  write("one/deep/Small.gguf", model("qwen4exp", 8000, 2_000_000));
  write("one/Big-00001-of-00002.gguf", model("qwen4exp", 1_048_576, 1_000_000));
  write("one/Big-00002-of-00002.gguf", Buffer.alloc(3_000_000));
  write("one/Alien.gguf", model("alien"));
  write("one/helper.gguf", model("dflash"));
  write("one/unfinished.gguf", "");
  write("one/readme.txt", "hello");
  write("one/.locks/Hidden.gguf", model("qwen4exp"));
  // The same folder by another name, as people do to have models on another disk. And one in a circle.
  symlinkSync(join(root, "one"), join(root, "two"), "junction");
  symlinkSync(join(root, "one"), join(root, "one/deep/circle"), "junction");

  const found = findModels([join(root, "one"), join(root, "two"), join(root, "nowhere")]);
  expect(found.map(({ label }) => label)).toEqual(["Big", "Small", "Alien"]);
  expect(found[0]).toEqual({
    value: join(root, "one", "Big-00001-of-00002.gguf"),
    label: "Big",
    detail: `4 MB, conversations of up to 1,048,576 tokens, in ${join(root, "one")}`,
  });
  expect(found[1]!.detail).toStartWith("2 MB, conversations of up to 8,000 tokens");
  expect(found[2]!.warning).toContain("alien");
});

test("a chosen model keeps the path that was typed", () => {
  const typed = write("mine/Mine.gguf", model("qwen4exp")).replaceAll("\\", "/");
  const { model: models } = detect({ model: typed, folders: [join(root, "mine")] });
  expect(models!.filter(({ label }) => label === "Mine").map(({ value }) => value)).toEqual([typed]);
});

test("the usual folders follow the settings of the programs that own them", () => {
  expect(usualFolders({}, root)).toContain(join(root, ".lmstudio", "models"));
  write(".lmstudio/settings.json", JSON.stringify({ downloadsFolder: "/disk/models" }));
  expect(usualFolders({}, root)).toContain("/disk/models");
  write(".lmstudio/settings.json", "{ broken");
  expect(usualFolders({ HF_HOME: "/face", LLAMA_CACHE: "/llama" }, root)).toEqual(
    expect.arrayContaining([join(root, ".lmstudio", "models"), join("/face", "hub"), "/llama"]),
  );
});

test("the program is found in PATH, or where it is usually installed", () => {
  const name = process.platform === "win32" ? "seppia.exe" : "seppia";
  const env = { PATH: join(root, "nothing"), LOCALAPPDATA: root };
  const usual = write(process.platform === "win32" ? `seppia/bin/${name}` : `.local/bin/${name}`, "");
  expect(findProgram("seppia", env, root).map(({ value }) => value)).toContain(usual);
  expect(findProgram(process.execPath, env, root)).toMatchObject([{ value: process.execPath }]);
});
