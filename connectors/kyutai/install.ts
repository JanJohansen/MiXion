// Gets the program and one of its models, and tells how to start them.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { download, isComplete, NotAllowed, sizeOf } from "@mixion/speech/download";
import { MODEL, type Program, TERMS, type Variant, VOICE } from "./files";

/** What the program with the model needs, as JSON to speak.ts. */
export interface Place {
  program: string[];
  config: string;
  voice: string;
  /** What files about voices must have been made with, or null if this model cannot copy voices. */
  copiesWith: string | null;
}

export const needsOf = ({ open, withTerms }: Variant, token: string) =>
  token
    ? `${sizeOf(withTerms)} from huggingface.co, with your token, and the program from github.com`
    : `${sizeOf(open)} from huggingface.co, and the program from github.com. It only has a voice of its own, until there is a token in the settings of the plugin`;

/** Null if something is missing. With a token, the model that can copy voices is wanted. */
export function findPlace(root: string, variant: Variant, program: Program | null, token: string): Place | null {
  if (!program) return null;
  const { key, common, open, withTerms, tokenizer } = variant;
  const executable = join(root, "program", program.path);
  const canCopy = isComplete(root, withTerms);
  if (!existsSync(executable) || !isComplete(root, common) || !(canCopy || (!token && isComplete(root, open)))) return null;
  const config = join(root, canCopy ? "with-terms.yaml" : "open.yaml");
  const model = join(root, (canCopy ? withTerms : open).folder, MODEL);
  const text = readFileSync(join(import.meta.dir, "configs", `${key}.yaml`), "utf8")
    .replaceAll(": MODEL\n", () => `: ${inYaml(model)}\n`)
    .replaceAll(": TOKENIZER\n", () => `: ${inYaml(join(root, common.folder, tokenizer))}\n`);
  if (!existsSync(config) || readFileSync(config, "utf8") !== text) writeFileSync(config, text);
  return {
    program: [executable],
    config,
    voice: join(root, common.folder, VOICE),
    copiesWith: canCopy ? withTerms.files[0]!.gitId!.slice(0, 8) : null,
  };
}
/** A text in JSON is also one in YAML. */
const inYaml = (path: string) => JSON.stringify(path.replaceAll("\\", "/"));

export async function install(
  root: string,
  { common, open, withTerms }: Variant,
  program: Program | null,
  token: string,
  tell: (progress: string) => void,
  signal: AbortSignal,
): Promise<void> {
  if (!program) throw new Error(`Kyutai has no program for ${process.platform} on ${process.arch}`);
  mkdirSync(root, { recursive: true });
  // First, since this is what can be refused.
  try {
    await download(root, token ? { ...withTerms, token } : open, tell, signal);
  } catch (error) {
    if (!token || !(error instanceof NotAllowed)) throw error;
    throw new Error(`Hugging Face refused. Accept the terms at ${TERMS}, and check that the token may read such models`);
  }
  await download(root, common, tell, signal);
  if (!existsSync(join(root, "program", program.path))) {
    await download(root, program.archive, tell, signal);
    await unpack(join(root, program.archive.folder, program.archive.files[0]!.path), join(root, "program"), signal);
    rmSync(join(root, program.archive.folder), { recursive: true, force: true });
  }
}

/** The folder is only there when all of it has been unpacked. */
async function unpack(archive: string, to: string, signal: AbortSignal): Promise<void> {
  const part = `${to}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(part, { recursive: true });
  // The one that comes with Windows also reads zip files. Others with the same name do not.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  const child = Bun.spawn([tar, "-xf", archive, "-C", part], { stdin: "ignore", stdout: "ignore", stderr: "pipe", signal, windowsHide: true });
  const problem = await new Response(child.stderr).text();
  if ((await child.exited) !== 0) throw new Error(`The program could not be unpacked: ${problem.trim().slice(0, 300)}`);
  rmSync(to, { recursive: true, force: true });
  renameSync(part, to);
}
