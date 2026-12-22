// Asks a person before Pi uses files and commands (DESIGN 14.9).

import { basename, resolve } from "node:path";
import { type ExtensionFactory, getPackageDir } from "@earendil-works/pi-coding-agent";
import type { Turn } from "@mixion/agent";
import { isInside } from "./config";

const LONGEST = 20_000;
/** They can contain keys. */
const SECRET = /^(auth|models|mcp)\.json$/i;

interface GuardOptions {
  cwd: string;
  config: string;
  /** The folders of the skills that were chosen for the agent. */
  skills: readonly string[];
  /** Tools that ask by themselves, if that is needed. */
  free: readonly string[];
  /** The one that is being done. */
  turn: () => Turn | null;
}

export function guard({ cwd, config, skills, free, turn }: GuardOptions): ExtensionFactory {
  return (pi) => {
    pi.on("tool_call", async ({ toolName, input }) => {
      const now = turn();
      const args = input as Record<string, unknown>;
      if (!now) return { block: true, reason: "Nobody has asked for this" };
      // What a tool does must be in the session before it is done.
      await now.saved();
      if (free.includes(toolName) || now.access.ownTools === "on") return;
      if (now.access.ownTools === "off") {
        if (toolName === "read" && mayReadIn(skills, args, cwd)) return;
        return { block: true, reason: "You may only read your skills" };
      }
      if (mayRead(toolName, args, cwd, config, skills)) return;
      try {
        await now.allow({ ...requestFor(toolName, args), needsSystem: true });
      } catch (error) {
        return { block: true, reason: (error as Error).message };
      }
    });
  };
}

/** A file in one of these folders. */
function mayReadIn(folders: readonly string[], { path }: Record<string, unknown>, cwd: string): boolean {
  if (typeof path !== "string" || /^[~@]/.test(path.trim())) return false;
  const file = resolve(cwd, path.trim());
  return folders.some((folder) => isInside(file, folder)) && !SECRET.test(basename(file));
}

/** Its own folder, its skills, its configuration and its manual may be read without asking, but not its keys. */
export function mayRead(
  tool: string,
  args: Record<string, unknown>,
  cwd: string,
  config: string,
  skills: readonly string[] = [],
): boolean {
  const { path = "." } = args;
  if (tool === "tool_search") return true;
  if (!["read", "ls", "find", "grep"].includes(tool) || typeof path !== "string") return false;
  // Pi gives these a meaning of their own.
  if (/^[~@]/.test(path.trim())) return false;
  if (mayReadIn([cwd, getPackageDir(), ...skills], { path }, cwd)) return true;
  const file = resolve(cwd, path.trim());
  // Grep shows what is in files.
  return tool !== "grep" && isInside(file, config) && !SECRET.test(basename(file));
}

export function requestFor(tool: string, args: Record<string, unknown>): { title: string; text: string; kind: string } {
  const { path, command, content, edits } = args;
  switch (tool) {
    case "bash":
    case "powershell":
      return { title: "Run a command?", text: cut(command), kind: "commands" };
    case "write":
      return { title: `Write ${path}?`, text: cut(content), kind: "files" };
    case "edit":
      return { title: `Change ${path}?`, text: cut(changes(edits) || json(args)), kind: "files" };
    case "read":
    case "ls":
    case "find":
    case "grep":
      return { title: `Read ${path ?? "its folder"}?`, text: cut(tool === "read" ? path : json(args)), kind: "reading" };
    default:
      return { title: `Use ${tool}?`, text: cut(json(args)), kind: `tool ${tool}` };
  }
}

/** What people see among the messages, also before it is done and if it never is. */
export function describeUse(tool: string, args: Record<string, unknown> = {}): string {
  const { path, command, pattern } = args;
  switch (tool) {
    case "bash":
    case "powershell":
      return `Run ${firstLine(command)}`;
    case "write":
      return `Write ${path}`;
    case "edit":
      return `Change ${path}`;
    case "read":
      return `Read ${path}`;
    case "ls":
      return `Look in ${path ?? "its folder"}`;
    case "find":
    case "grep":
      return `Search for ${firstLine(pattern)}`;
    default:
      return tool;
  }
}

function changes(edits: unknown): string {
  if (!Array.isArray(edits)) return "";
  const lines = (sign: string, text: unknown) => String(text ?? "").split("\n").map((line) => `${sign} ${line}`);
  return edits.map(({ oldText, newText }) => [...lines("-", oldText), ...lines("+", newText)].join("\n")).join("\n\n");
}

const json = (value: unknown) => JSON.stringify(value, null, 1);

/** Somebody who says yes must know if there is more than they can see. */
function cut(given: unknown): string {
  const text = String(given ?? "");
  const rest = text.length - LONGEST;
  return rest > 0 ? `(${rest} characters are left out at the end)\n${text.slice(0, LONGEST)}…` : text;
}

function firstLine(given: unknown): string {
  const [line = "", ...others] = String(given ?? "").trim().split("\n");
  return line.length > 100 || others.length > 0 ? `${line.slice(0, 100)}…` : line;
}
