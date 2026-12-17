import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { download, type Files, isComplete, NotAllowed } from "../src/download";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

const CONTENT: Record<string, string> = { "big.onnx": "x".repeat(300_000), "sub/small.txt": "hello" };

function setUp(change: (path: string) => Response | undefined = () => undefined) {
  const root = mkdtempSync(join(tmpdir(), "mixion-download-"));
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

test("a token is sent to the one who asks for it, and not to the place where the file is", async () => {
  const seen: [string, string | null][] = [];
  const serve = (name: string, answer: (path: string) => Response) => {
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(request) {
        seen.push([name, request.headers.get("authorization")]);
        return answer(new URL(request.url).pathname);
      },
    });
    cleanUps.push(() => server.stop(true));
    return `http://127.0.0.1:${server.port}`;
  };
  const store = serve("store", () => new Response(CONTENT["sub/small.txt"]));
  const owner = serve("owner", (path) => Response.redirect(path === "/old/small.txt" ? "/new/small.txt" : `${store}/x`, 302));
  const { root } = setUp();
  const sha256 = createHash("sha256").update(CONTENT["sub/small.txt"]!).digest("hex");
  const files: Files = { folder: "model", from: `${owner}/old`, token: "secret", files: [{ path: "small.txt", size: 5, sha256 }] };
  await go(root, files);
  expect(isComplete(root, files)).toBe(true);
  expect(seen).toEqual([["owner", "Bearer secret"], ["owner", "Bearer secret"], ["store", null]]);
});

test("a refused token is told in a way of its own", async () => {
  const { root, files } = setUp(() => new Response("", { status: 403 }));
  await expect(go(root, { ...files, token: "secret" })).rejects.toBeInstanceOf(NotAllowed);
});

test("a file can be checked with the id that Git has for it", async () => {
  // What Git says about a file that Hugging Face shows openly: its id, its checksum and its size.
  const pointer = "version https://git-lfs.github.com/spec/v1\noid sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824\nsize 5\n";
  const gitId = createHash("sha1").update(`blob ${pointer.length}\0${pointer}`).digest("hex");
  const { root, files } = setUp();
  const only = (id: string): Files => ({ ...files, files: [{ path: "sub/small.txt", size: 5, gitId: id }] });
  await expect(go(root, only(gitId.replace(/./, "x")))).rejects.toThrow("not the file that was expected");
  await go(root, only(gitId));
  expect(isComplete(root, only(gitId))).toBe(true);
});
