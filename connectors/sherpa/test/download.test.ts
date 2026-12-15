import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { download, type Files, isComplete, sizeOf } from "../download";
import { PARAKEET, POCKET } from "../models";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

const CONTENT: Record<string, string> = { "big.onnx": "x".repeat(300_000), "sub/small.txt": "hello" };

function setUp(change: (path: string) => Response | undefined = () => undefined) {
  const root = mkdtempSync(join(tmpdir(), "mixion-sherpa-"));
  cleanUps.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const asked: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = new URL(request.url).pathname.slice(1);
      asked.push(path);
      return change(path) ?? new Response(CONTENT[path]);
    },
  });
  cleanUps.push(() => server.stop(true));
  const files: Files = {
    folder: "model",
    from: `http://127.0.0.1:${server.port}`,
    files: Object.entries(CONTENT).map(([path, text]) => ({
      path,
      size: text.length,
      sha256: createHash("sha256").update(text).digest("hex"),
    })),
  };
  return { root, asked, files };
}
const go = (root: string, files: Files, signal = new AbortController().signal, tell = (_: string) => {}) => download(root, files, tell, signal);

test("files are fetched once, and what is there already is kept", async () => {
  const { root, asked, files } = setUp();
  expect(isComplete(root, files)).toBe(false);
  const told: string[] = [];
  await go(root, files, undefined, (text) => told.push(text));
  expect(told[0]).toBe("0 of 0 MB");
  expect(isComplete(root, files)).toBe(true);
  expect(readFileSync(join(root, "model/sub/small.txt"), "utf8")).toBe("hello");
  expect(asked).toEqual(["big.onnx", "sub/small.txt"]);
  rmSync(join(root, "model/sub/small.txt"));
  await go(root, files);
  expect(asked).toEqual(["big.onnx", "sub/small.txt", "sub/small.txt"]);
});

test.each([
  ["something else of the same size", () => new Response("jello")],
  ["too much", () => new Response("hello, and more")],
  ["too little", () => new Response("hell")],
  ["a page that says no", () => new Response("no", { status: 404 })],
])("%s is refused, and leaves nothing", async (_, answer) => {
  const { root, files } = setUp((path) => (path.startsWith("sub") ? answer() : undefined));
  await expect(go(root, files)).rejects.toThrow("sub/small.txt");
  expect(readdirSync(join(root, "model/sub"))).toEqual([]);
  expect(existsSync(join(root, "model/big.onnx"))).toBe(true);
  expect(isComplete(root, files)).toBe(false);
});

test("it can be stopped", async () => {
  const { root, files } = setUp((path) => (path === "big.onnx" ? new Response(new ReadableStream({ start: (output) => output.enqueue(new Uint8Array(1000)) })) : undefined));
  const control = new AbortController();
  const going = go(root, files, control.signal);
  setTimeout(() => control.abort(), 50);
  await expect(going).rejects.toThrow();
  expect(readdirSync(join(root, "model"))).toEqual([]);
});

test("a file that was cut off is not enough", async () => {
  const { root, files } = setUp();
  await go(root, files);
  writeFileSync(join(root, "model/big.onnx"), "x");
  expect(isComplete(root, files)).toBe(false);
});

test("the real models come from one version that cannot change", () => {
  for (const { from, files } of [PARAKEET, POCKET]) {
    expect(from).toMatch(/^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}$/);
    for (const { sha256, size } of files) {
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(size).toBeGreaterThan(0);
    }
  }
  expect(sizeOf(PARAKEET)).toBe("661 MB");
  expect(sizeOf(POCKET)).toBe("200 MB");
});
