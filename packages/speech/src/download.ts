// Gets the files of a model, and checks that they are the ones that we know.

import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

export interface ModelFile {
  path: string;
  size: number;
  /** Of what is in it. */
  sha256?: string;
  /**
   * Of a large file in Git, if its owner does not tell the checksum: the id of the small file that
   * Git has instead of it. That one has the checksum in it, so it can only be the same file.
   */
  gitId?: string;
}
export interface Files {
  /** The name of the folder. */
  folder: string;
  /** Where the files are, for one version that never changes. */
  from: string;
  files: readonly ModelFile[];
  /** For files whose owner wants to know who gets them. It is only sent to the address in `from`. */
  token?: string;
}

/** Those who own a file have not allowed it. */
export class NotAllowed extends Error {}

/** By their sizes, since it takes seconds to read them. They are checked when they arrive. */
export const isComplete = (root: string, { folder, files }: Files) =>
  files.every(({ path, size }) => {
    const file = join(root, folder, path);
    return existsSync(file) && statSync(file).size === size;
  });

const megabytes = (bytes: number) => Math.round(bytes / 1e6).toLocaleString("en");
export const sizeOf = ({ files }: Files) => `${megabytes(files.reduce((sum, { size }) => sum + size, 0))} MB`;

/** Gets the files that are not there. A file has its name only when all of it has come. */
export async function download(root: string, model: Files, tell: (progress: string) => void, signal: AbortSignal): Promise<void> {
  const { folder, from, files, token } = model;
  let done = 0;
  for (const { path, size, ...known } of files) {
    const target = join(root, folder, path);
    if (existsSync(target) && statSync(target).size === size) {
      done += size;
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    const part = `${target}.part`;
    const answer = await get(`${from}/${path}`, token, signal);
    if (answer.status === 401 || answer.status === 403) throw new NotAllowed(`${new URL(from).host} does not allow ${path}`);
    if (!answer.ok || !answer.body) throw new Error(`${new URL(from).host} answered with ${answer.status} for ${path}`);
    const hash = createHash("sha256");
    const output = createWriteStream(part);
    const failed = new Promise<never>((_, reject) => output.on("error", reject));
    failed.catch(() => {});
    let told = 0;
    let got = 0;
    try {
      for await (const piece of answer.body) {
        got += piece.length;
        if (got > size) break;
        hash.update(piece);
        if (!output.write(piece)) await Promise.race([new Promise((resolve) => output.once("drain", resolve)), failed]);
        if (Date.now() - told > 500) {
          told = Date.now();
          tell(`${megabytes(done + got)} of ${sizeOf(model)}`);
        }
      }
      await Promise.race([new Promise<void>((resolve) => output.end(resolve)), failed]);
      if (got !== size || !isSame(hash.digest("hex"), size, known)) throw new Error(`${path} is not the file that was expected`);
      renameSync(part, target);
    } catch (error) {
      output.destroy();
      rmSync(part, { force: true, maxRetries: 5, retryDelay: 100 });
      throw error;
    }
    done += size;
  }
}

function isSame(sha256: string, size: number, known: Pick<ModelFile, "sha256" | "gitId">): boolean {
  if (known.sha256) return sha256 === known.sha256;
  const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${sha256}\nsize ${size}\n`;
  return createHash("sha1").update(`blob ${pointer.length}\0${pointer}`).digest("hex") === known.gitId;
}

/** Large files are often at another address, which must not get the token. */
async function get(url: string, token: string | undefined, signal: AbortSignal): Promise<Response> {
  if (!token) return fetch(url, { signal });
  const { origin } = new URL(url);
  for (let count = 0; count < 5; count++) {
    const headers: Record<string, string> = new URL(url).origin === origin ? { authorization: `Bearer ${token}` } : {};
    const answer = await fetch(url, { signal, headers, redirect: "manual" });
    const next = answer.status >= 300 && answer.status < 400 && answer.headers.get("location");
    if (!next) return answer;
    await answer.body?.cancel();
    url = new URL(next, url).href;
  }
  throw new Error(`${new URL(origin).host} sends us from one place to the next`);
}
