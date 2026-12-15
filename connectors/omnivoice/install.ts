// Makes a Python of its own with OmniVoice, with the program uv.

import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** These work together. A newer PyTorch had no version for the graphics card on Windows when this was made. */
const PACKAGES = ["omnivoice==0.2.1", "torch==2.11.0", "torchaudio==2.11.0"];
const CUDA = "cu130";
export const MODEL = "k2-fsa/OmniVoice";
/** One version that cannot change. */
const REVISION = "3fc979d1cd72492cd679c5ac2611e0d7ac047ba1";
export const NEEDS = "about 9 GB from pypi.org, pytorch.org and huggingface.co, also the model, which may not be used commercially";

const pythonIn = (folder: string) => join(folder, ...(process.platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"]));
/** Written when everything has been installed, with what that was. */
const doneIn = (folder: string) => join(folder, "installed.json");
const content = JSON.stringify({ packages: PACKAGES, cuda: CUDA, revision: REVISION });

export interface Place {
  python: string;
  /** Where the model is. */
  model: string;
}

/** Null if it has not been installed, or only a part of it. */
export async function findPlace(folder: string): Promise<Place | null> {
  const done = Bun.file(doneIn(folder));
  if (!(await done.exists())) return null;
  const { model, ...rest } = await done.json();
  return JSON.stringify(rest) === content && existsSync(pythonIn(folder)) && existsSync(model) ? { python: pythonIn(folder), model } : null;
}

export async function install(folder: string, tell: (progress: string) => void, signal: AbortSignal): Promise<void> {
  const uv = Bun.which("uv");
  if (!uv) throw new Error("The program uv is needed. It can be found at docs.astral.sh/uv");
  rmSync(doneIn(folder), { force: true });
  const python = pythonIn(folder);
  if (!existsSync(python)) await run([uv, "venv", "--python", "3.12", folder], "Making a Python of its own", tell, signal);
  await run([uv, "pip", "install", "--python", python, `--torch-backend=${CUDA}`, ...PACKAGES], "Getting PyTorch and OmniVoice", tell, signal);
  const model = await run([python, "-c", DOWNLOAD, MODEL, REVISION], "Getting the model", tell, signal);
  writeFileSync(doneIn(folder), JSON.stringify({ ...JSON.parse(content), model: model.trim().split("\n").at(-1)!.trim() }));
}

/** It goes to the usual folder of Hugging Face, so a model that is there already is used. */
const DOWNLOAD = `
import sys
from huggingface_hub import snapshot_download
print(snapshot_download(sys.argv[1], revision=sys.argv[2]))
`;

async function run(command: string[], what: string, tell: (progress: string) => void, signal: AbortSignal): Promise<string> {
  tell(`${what}…`);
  const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "pipe", signal, windowsHide: true });
  let problem = "";
  const reading = (async () => {
    const decoder = new TextDecoder();
    for await (const piece of child.stderr) {
      const line = Bun.stripANSI(decoder.decode(piece, { stream: true })).split(/[\r\n]+/).map((text) => text.trim()).filter(Boolean).at(-1);
      if (!line) continue;
      problem = line.slice(0, 300);
      tell(`${what}: ${problem}`);
    }
  })();
  const [output] = await Promise.all([new Response(child.stdout).text(), reading]);
  if (signal.aborted) throw new Error("It was stopped");
  if ((await child.exited) !== 0) throw new Error(`${what} failed: ${problem}`);
  return output;
}
