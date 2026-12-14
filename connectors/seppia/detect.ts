// Finds Seppia and its models, so that nobody has to type where they are (DESIGN 14.6).

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { readModelFile } from "./gguf";

interface Choice {
  value: string;
  label: string;
  detail?: string;
  warning?: string;
}
type Environment = Record<string, string | undefined>;

/** The kinds of models that Seppia is known to run. A newer version may run more. */
const KNOWN = ["qwen4exp"];
/** They guess ahead for another model, and cannot answer by themselves. */
const HELPERS = ["dflash"];
/** "model-00001-of-00002.gguf" */
const PART = /-(\d{5})-of-\d{5}$/;
const DEEPEST = 6;
const MOST_ENTRIES = 20_000;

export default function detect({ model = "", program = "seppia", folders = [] }: {
  model?: string;
  program?: string;
  folders?: string[];
}): Record<string, Choice[]> {
  // Where the chosen one is comes first, so that its path stays as it was typed.
  const places = [...(model ? [dirname(model)] : []), ...folders, ...usualFolders(process.env, homedir())];
  const models = findModels(places).map((found) =>
    model && resolve(found.value) === resolve(model) ? { ...found, value: model } : found,
  );
  return { program: findProgram(program, process.env, homedir()), model: models };
}

export function findProgram(program: string, env: Environment, home: string): Choice[] {
  const path = Bun.which(program, { PATH: env.PATH ?? env.Path ?? "" });
  if (path) return [{ value: program, label: program, detail: path }];
  return [
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "seppia", "bin", "seppia.exe")] : []),
    join(home, ".local", "bin", "seppia"),
    "/usr/local/bin/seppia",
    "/opt/seppia/bin/seppia",
  ]
    .filter((file) => existsSync(file))
    .map((file) => ({ value: file, label: file }));
}

/** Where LM Studio, Hugging Face and llama.cpp keep models. */
export function usualFolders(env: Environment, home: string): string[] {
  const cache = env.XDG_CACHE_HOME || join(home, ".cache");
  return [
    lmStudioFolder(home),
    join(home, ".cache", "lm-studio", "models"),
    env.HF_HUB_CACHE || join(env.HF_HOME || join(cache, "huggingface"), "hub"),
    env.LLAMA_CACHE || join(env.LOCALAPPDATA || cache, "llama.cpp"),
    join(home, "Library", "Caches", "llama.cpp"),
  ];
}

/** It can be changed in LM Studio. */
function lmStudioFolder(home: string): string {
  const usual = join(home, ".lmstudio", "models");
  try {
    const { downloadsFolder } = JSON.parse(readFileSync(join(home, ".lmstudio", "settings.json"), "utf8"));
    return typeof downloadsFolder === "string" && downloadsFolder ? downloadsFolder : usual;
  } catch {
    return usual;
  }
}

export function findModels(folders: string[]): Choice[] {
  const found: (Choice & { isKnown: boolean })[] = [];
  const seen = new Set<string>();
  for (const { path, size } of folders.flatMap((folder) => filesIn(folder, seen))) {
    const name = basename(path).replace(/\.gguf$/i, "");
    const part = PART.exec(name)?.[1];
    if (part && part !== "00001") continue;
    const about = readModelFile(path);
    if (!about || HELPERS.includes(about.architecture)) continue;
    const isKnown = KNOWN.includes(about.architecture);
    const facts = [
      sizeText(part ? sizeOfAll(path) : size),
      `conversations of up to ${about.context.toLocaleString("en")} tokens`,
      `in ${dirname(path)}`,
    ];
    found.push({
      value: path,
      label: name.replace(PART, ""),
      detail: facts.join(", "),
      ...(!isKnown && { warning: `Seppia may not be able to run this kind of model, ${about.architecture}` }),
      isKnown,
    });
  }
  return found
    .sort((a, b) => Number(b.isKnown) - Number(a.isKnown) || a.label.localeCompare(b.label))
    .map(({ isKnown, ...choice }) => choice);
}

/** The .gguf files in a folder and those below it. What has been seen already is passed over. */
function filesIn(top: string, seen: Set<string>): { path: string; size: number }[] {
  const files: { path: string; size: number }[] = [];
  let entries = 0;
  const look = (folder: string, depth: number): void => {
    for (const name of namesIn(folder)) {
      if (++entries > MOST_ENTRIES) return;
      if (name.startsWith(".")) continue;
      const path = join(folder, name);
      try {
        // Hugging Face uses links to files, and people use links to folders on other disks.
        const { size, ...stat } = infoOf(path);
        const isModel = stat.isFile && /\.gguf$/i.test(name) && size > 0;
        if (!isModel && !(stat.isFolder && depth < DEEPEST)) continue;
        const real = realpathSync(path);
        if (seen.has(real)) continue;
        seen.add(real);
        if (isModel) files.push({ path, size });
        else look(path, depth + 1);
      } catch {
        // It is gone, or may not be read.
      }
    }
  };
  look(top, 0);
  return files;
}

function infoOf(path: string): { size: number; isFile: boolean; isFolder: boolean } {
  const stat = statSync(path);
  return { size: stat.size, isFile: stat.isFile(), isFolder: stat.isDirectory() };
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder).sort();
  } catch {
    return []; // Most people do not have all of these folders.
  }
}

/** Of a model in several files. */
function sizeOfAll(first: string): number {
  const start = basename(first).replace(/00001(-of-\d{5}\.gguf)$/i, "");
  const end = /-of-\d{5}\.gguf$/i.exec(first)![0];
  return namesIn(dirname(first))
    .filter((name) => name.startsWith(start) && name.endsWith(end))
    .reduce((sum, name) => sum + infoOf(join(dirname(first), name)).size, 0);
}

function sizeText(bytes: number): string {
  return bytes < 1e9 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}
