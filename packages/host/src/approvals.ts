// Which plugins may run, and with what permissions (DESIGN 14.2). Somebody approves a plugin at
// the terminal, and again if a later version of it asks for more.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ACTIONS, isNothing, type Permissions, permissionsBeyond } from "@mixion/core";
import type { Plugin } from "./plugins";

interface Approval {
  permissions: Permissions;
  /** The hub has not heard about it yet. */
  isNew: boolean;
}

export class Approvals {
  readonly #file: string;

  constructor(folder: string) {
    this.#file = join(folder, "plugins.json");
  }

  covers({ id, permissions }: Plugin): boolean {
    const approval = this.#read()[id];
    return approval !== undefined && isNothing(permissionsBeyond(permissions, approval.permissions));
  }

  isNew(id: string): boolean {
    return this.#read()[id]?.isNew ?? true;
  }

  approve({ id, permissions }: Plugin): void {
    this.#write({ ...this.#read(), [id]: { permissions, isNew: true } });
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
  create: "create",
} as const;

export function describePermissions(permissions: Permissions): string[] {
  const lines = ACTIONS.filter((action) => permissions[action].length > 0).map(
    (action) => `${TEXTS[action]}: ${permissions[action].join(", ")}`,
  );
  if (permissions.record) lines.push("record the history of other devices");
  if (permissions.admin) lines.push("APPROVE DEVICES AND CHANGE PERMISSIONS");
  return lines.length > 0 ? lines : ["nothing"];
}
