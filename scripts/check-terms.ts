// Finds terms that MiXion no longer uses, in the code, the texts of the UI and the documents, so that they do
// not come back: bun run check:terms. OVERVIEW.md has the vocabulary, and DECISIONS.md has the terms before and after.
//
// It cannot tell every meaning of a word. A "device" is right for a lamp and wrong for a program, so only the
// names in the code that had it are looked for.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface Exception {
  file: RegExp;
  /** Without it, the whole file is an exception. */
  line?: RegExp;
  why: string;
}

export interface Term {
  before: RegExp;
  now: string;
  /** Only in the sentences of documents, and not in the code that they show. */
  isProse?: boolean;
  except?: Exception[];
}

/** Files that tell about the time before, or that must know the earlier names. */
const LEFT_OUT: Exception[] = [
  { file: /^docs\/(archive|mockups)\//, why: "They tell what was true then" },
  { file: /^docs\/(DECISIONS|REFACTORING)\.md$/, why: "They have the terms before and after" },
  { file: /^docs\/design\/network\.md$/, line: /^- \*\*A port is converted/, why: "It tells about the conversion" },
  { file: /^docs\/design\/(types|permissions)\.md$/, line: /2026-12-22|bun mixion convert/, why: "It tells about the conversion" },
  { file: /^packages\/host\/(src|test)\/convert(\.test)?\.ts$/, why: "It converts the earlier names" },
  { file: /^scripts\/agentScripts\/(old-data\.ts|upgrade\.ts)$/, why: "It makes and checks data with the earlier names" },
  { file: /^scripts\/check-terms(\.test)?\.ts$/, why: "It has the list" },
  { file: /^bun\.lock$|\.(svg|png|h264|pem)$/, why: "Nobody reads them as text" },
];

/** The ports of a session keep their names until step 5 of docs/REFACTORING.md. */
const SESSION: Exception = {
  file: /^(packages\/agent|apps\/(basic|chat)|connectors\/pi)\/|^examples\/|^packages\/core\/src\/standard\.ts$|^docs\/design\/agents\.md$/,
  why: "The ports of Session@1 change in step 5",
};

export const TERMS: Term[] = [
  { before: /\bDevices@\d|\bhub\/devices\b|\b(by|deployedBy|startedBy|createdBy|identity)\??\.device\b/, now: "Clients@1, hub/clients, client" },
  { before: /["']?\bcontrol["']?: \[|\bpermission `?"?control\b/, now: "use, as the name of the permission" },
  { before: /operators?(?![a-z])/i, now: "node type, or node for one in a flow" },
  { before: /outside.?agent/i, now: "MCP client, McpClient" },
  {
    before: /conversation/i,
    now: "session",
    except: [
      { file: /^connectors\/pi\//, line: /"conversations"/, why: "The name of a folder on the disk" },
      { file: /^scripts\/agentScripts\//, line: /plugins\/pi\/conversations/, why: "The name of a folder on the disk" },
      { file: /^docs\/OVERVIEW\.md$/, line: /learn\.microsoft\.com/, why: "What others call it" },
    ],
  },
  { before: /model.?servers?\b/i, now: "model provider, ModelProvider" },
  { before: /\bSpeechModel\b|\bmodels? for speech\b/, now: "audio model, AudioModel" },
  { before: /sound.?cleaner/i, now: "noise suppression model, NoiseSuppressionModel" },
  { before: /\bvideo\.Screen\b/, now: "video.VideoPlayer" },
  { before: /function.?block/i, now: "node type, function or script" },
  { before: /\bold value\b/i, now: "stale" },
  { before: /"ask an agent"|\btools? for agents\b/i, now: "AskAgent, Tool" },
  {
    before: /sound/i,
    now: "audio",
    except: [
      { file: /./, line: /\b(sounds? (better|more|natural)|models sound|(voice|speech) sounds|more even)\b/i, why: "The verb" },
      { file: /^docs\/MEASUREMENTS\.md$/, why: "A noise in a recording" },
      { file: /^packages\/core\/src\/standard\.ts$/, line: /user-sound/, why: "The name of an icon" },
      { file: /^packages\/ui\/src\/frame\.ts$/, line: /"mixion-sound/, why: "Browsers have stored it by this name" },
      { file: /^packages\/ui\/test\/audio\.test\.ts$/, line: /surround sound/, why: "The technical term" },
    ],
  },
  {
    before: /\bpieces?\b/i,
    now: "frame of a stream, chunk of bytes or part of a text",
    except: [
      { file: /./, line: /puzzle-piece/, why: "The name of an icon" },
      { file: /^apps\/flow\/test\/editor\.test\.ts$/, line: /"agent send picture/, why: "The ports of Session@1 change in step 5" },
      { file: /^\.claude\/skills\/wrapup\//, line: /piece of work/, why: "Ordinary English" },
      SESSION,
    ],
  },
  { before: /\bevents\.(began|heard)\b|`(began|heard)`|(?<!class=|v-if=)"(began|heard)"/, now: "speechStarted, transcribed" },
  {
    before: /\bouts\.problems?\b/,
    now: "outs.error, or outs.errors of a flow",
    except: [SESSION, { file: /^packages\/ui\/src\/talk\.ts$/, why: "The ports of Session@1 change in step 5" }],
  },
  {
    before: /\bouts\.state\b/,
    now: "outs.status, if it tells how an object works",
    except: [
      SESSION,
      { file: /^connectors\/homeassistant\//, why: "What a cover or an alarm is, such as open" },
      { file: /^packages\/ui\/src\/talk\.ts$/, why: "The ports of Session@1 change in step 5" },
    ],
  },
  { before: /\bins\.tools\b|\bthings in MiXion\b/i, now: "accessRules, Access rules" },
  { before: /\bins\b|\bouts\b|\b(an|the|its|each) out\b(?! of)/, now: "input, output", isProse: true },
];

/** A document without its code, so that the lines keep their numbers. */
function withoutCode(text: string): string {
  let isCode = false;
  return text
    .split("\n")
    .map((line) => {
      const isFence = line.trimStart().startsWith("```");
      if (isFence) isCode = !isCode;
      return isFence || isCode ? "" : line.replace(/`[^`]*`/g, "``");
    })
    .join("\n");
}

const isExcepted = (exceptions: Exception[], file: string, line: string) =>
  exceptions.some((one) => one.file.test(file) && (!one.line || one.line.test(line)));

/** Each place with an earlier term, such as `apps/chat/web/App.vue:12: "conversation" is now session`. */
export function findTerms(file: string, content: string, terms = TERMS): string[] {
  if (LEFT_OUT.some((one) => !one.line && one.file.test(file))) return [];
  const found: string[] = [];
  const isDocument = file.endsWith(".md");
  const lines = content.split(/\r?\n/);
  const prose = isDocument ? withoutCode(lines.join("\n")).split("\n") : [];
  for (const { before, now, isProse, except = [] } of terms) {
    if (isProse && !isDocument) continue;
    // Also the name of the file.
    if (!isProse && before.test(file) && !isExcepted(except, file, "")) found.push(`${file}: the name has "${before.exec(file)![0]}", which is now ${now}`);
    (isProse ? prose : lines).forEach((line, index) => {
      const [text] = before.exec(line) ?? [];
      if (text === undefined || isExcepted([...LEFT_OUT, ...except], file, lines[index]!)) return;
      found.push(`${file}:${index + 1}: "${text}" is now ${now}`);
    });
  }
  return found;
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const files = execFileSync("git", ["ls-files", "-z", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 1e8 });
  const found = [...new Set(files.split("\0").filter(Boolean))]
    .filter((file) => existsSync(join(root, file)))
    .flatMap((file) => findTerms(file, readFileSync(join(root, file), "utf8")));
  for (const line of found) console.error(line);
  if (found.length > 0) {
    console.error(`\n${found.length} earlier terms. OVERVIEW.md has the vocabulary. If one is right where it is, add an exception with the reason in scripts/check-terms.ts`);
    process.exit(1);
  }
  console.log("No earlier terms");
}
