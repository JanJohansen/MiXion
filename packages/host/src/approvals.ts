// Which plugins may run, and with what permissions (DESIGN 14.2). Somebody approves a plugin at
// the terminal, and again if a later version of it asks for more.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ACTIONS, completePermissions, isNothing, type Permissions, permissionsBeyond } from "@mixion/core";
import type { Plugin } from "./plugins";

interface Approval {
  permissions: Permissions;
  /** Its operators may run in the flow server. */
  operators?: boolean;
  /** Its controls may run in browsers. */
  controls?: boolean;
  /** An administrator has turned it off. */
  isOff?: boolean;
  /** The hub has not heard about it yet. */
  isNew: boolean;
}

export class Approvals {
  readonly #file: string;

  constructor(folder: string) {
    this.#file = join(folder, "plugins.json");
  }

  /** True if the plugin may be used, with everything that it asks for now. */
  covers({ id, permissions, operators, controls }: Plugin): boolean {
    const approval = this.#read()[id];
    if (!approval || (operators && !approval.operators) || (controls && !approval.controls)) return false;
    return isNothing(permissionsBeyond(permissions, completePermissions(approval.permissions)));
  }

  isNew(id: string): boolean {
    return this.#read()[id]?.isNew ?? true;
  }

  approve({ id, permissions, operators, controls }: Plugin): void {
    const approval = {
      permissions,
      isNew: true,
      ...(operators && { operators: true }),
      ...(controls && { controls: true }),
    };
    this.#write({ ...this.#read(), [id]: approval });
  }

  isOff(id: string): boolean {
    return this.#read()[id]?.isOff ?? false;
  }

  setOff(id: string, isOff: boolean): void {
    const all = this.#read();
    if (all[id]) this.#write({ ...all, [id]: { ...all[id], isOff } });
  }

  markUsed(id: string): void {
    const all = this.#read();
    if (all[id]) this.#write({ ...all, [id]: { ...all[id], isNew: false } });
  }

  #read(): Record<string, Approval> {
    try {
      return JSON.parse(readFileSync(this.#file, "utf8"));
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return {};
      throw new Error(`${this.#file} cannot be read: ${(error as Error).message}`);
    }
  }

  #write(all: Record<string, Approval>): void {
    mkdirSync(dirname(this.#file), { recursive: true });
    // Never leaves half a file behind.
    writeFileSync(`${this.#file}.new`, `${JSON.stringify(all, null, 2)}\n`);
    renameSync(`${this.#file}.new`, this.#file);
  }
}

const TEXTS = {
  share: "share or offer",
  read: "read",
  control: "control",
  edit: "change what these are",
  create: "create",
  act: "do all this for whoever asks, if they may do it themselves",
} as const;

/** What somebody should know before they approve a plugin. */
export function describePlugin({ title, about, permissions, server, web, operators, controls }: Plugin): string[] {
  const { description, version, author, license, homepage, repository } = about;
  const facts = [
    description,
    [version && `version ${version}`, author && `by ${author}`, license && `licence ${license}`].filter(Boolean).join(", "),
    ...new Set([homepage, repository]),
  ];
  return [
    ...facts.filter(Boolean),
    `${title} asks to:`,
    ...describePermissions(permissions).map((line) => `  ${line}`),
    "It contains:",
    ...(server ? ["  a program, which can also use the files and the network of this machine"] : []),
    ...(web ? ["  a web app, which can do everything that the browser showing it may do"] : []),
    ...(operators ? ["  operators for flows, which can do everything that the flow server can"] : []),
    ...(controls ? ["  a look for its nodes, which can do everything that the browser showing it may do"] : []),
    ...(server || web || operators || controls ? [] : ["  nothing that runs"]),
  ];
}

export function describePermissions(permissions: Permissions): string[] {
  const lines = ACTIONS.filter((action) => permissions[action].length > 0).map(
    (action) => `${TEXTS[action]}: ${permissions[action].join(", ")}`,
  );
  if (permissions.record) lines.push("record the history of other clients");
  if (permissions.code) lines.push("WRITE CODE THAT RUNS IN THE FLOW SERVER");
  if (permissions.system) lines.push("LET PROGRAMS CHANGE FILES AND RUN COMMANDS ON THIS MACHINE");
  if (permissions.admin) lines.push("APPROVE CLIENTS AND CHANGE PERMISSIONS");
  return lines.length > 0 ? lines : ["nothing"];
}
