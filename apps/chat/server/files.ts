// Instructions and skills that agents share (DESIGN 14.7): our own folder, and those in the settings.

import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { requireCode, shareFiles, skillText } from "@mixion/agent";
import { MixionError } from "@mixion/core";
import type { Hub } from "@mixion/sdk";

export interface FolderSetting {
  name: string;
  folder: string;
  canEdit?: boolean;
}

export async function offerFiles(hub: Hub, { data, folders = {}, everyMs }: { data: string; folders?: Record<string, FolderSetting>; everyMs?: number }) {
  mkdirSync(data, { recursive: true });
  const trash = join(data, "trash");
  const rest = { trash, ...(everyMs && { everyMs }) };
  const own = await shareFiles(hub, { folder: data, canEdit: true, ...rest });
  const all = [own];
  const used = new Set([resolve(data)]);
  for (const { folder, canEdit = false } of Object.values(folders)) {
    if (!folder.trim()) continue;
    const path = resolve(folder.trim().replace(/^~(?=$|[\\/])/, homedir()));
    if (used.has(path)) continue;
    used.add(path);
    // The ids stay the same when other folders are added or removed.
    const prefix = `${createHash("sha256").update(path).digest("hex").slice(0, 6)}-`;
    all.push(await shareFiles(hub, { folder: path, canEdit, prefix, ...rest }));
  }

  const { calls } = await hub.share("AgentFiles@1", { key: "files", name: "Instructions and skills" });
  calls.createInstructions.handle(async ({ name, text }) => ({ object: await own.create("instructions", name, text) }));
  calls.createSkill.handle(async ({ name, description, text }, { may }) => {
    requireCode(may);
    if (!description.trim()) throw new MixionError("invalid_value", "A skill needs a description, so that agents know when to use it");
    return { object: await own.create("skill", name, skillText(name, description, text)) };
  });
  return { stop: () => all.forEach((files) => files.stop()) };
}
