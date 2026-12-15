// Gets the files of a model, and checks that they are the ones that we know.

import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

export interface ModelFile {
  path: string;
  size: number;
  sha256: string;
}
export interface Files {
  /** The name of the folder. */
  folder: string;
  /** Where the files are, for one version that never changes. */
  from: string;
  files: readonly ModelFile[];
}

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
  const { folder, from, files } = model;
  let done = 0;
  for (const { path, size, sha256 } of files) {
    const target = join(root, folder, path);
    if (existsSync(target) && statSync(target).size === size) {
      done += size;
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    const part = `${target}.part`;
    const answer = await fetch(`${from}/${path}`, { signal });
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
      if (got !== size || hash.digest("hex") !== sha256) throw new Error(`${path} is not the file that was expected`);
      renameSync(part, target);
    } catch (error) {
      output.destroy();
      rmSync(part, { force: true, maxRetries: 5, retryDelay: 100 });
      throw error;
    }
    done += size;
  }
}
