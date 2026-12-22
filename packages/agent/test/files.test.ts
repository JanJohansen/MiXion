// Files with instructions and skills, as objects.

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker, EVERYTHING, type Gate, NOTHING, type Session } from "@mixion/core";
import { createHub } from "@mixion/sdk";
import { aboutSkill, type FilesOptions, shareFiles, skillName, skillText } from "../src/files";

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0).reverse()) close();
});

async function until(condition: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}

async function setUp(rest: Partial<FilesOptions> = {}, broker = new Broker({ onWarning: () => {} })) {
  const folder = mkdtempSync(join(tmpdir(), "mixion-files-"));
  closing.push(() => rmSync(folder, { recursive: true, force: true }));
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(() => hub.close());
    return hub;
  };
  const put = (path: string, text: string) => {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  const begin = async () => {
    const files = await shareFiles(connect("owner"), { folder, trash: join(folder, "trash"), canEdit: true, everyMs: 10, ...rest });
    closing.push(() => files.stop());
    return files;
  };
  const user = connect("user");
  const idsOf = async (type: string) => {
    const found = user.discover(type);
    await found.ready;
    const ids = found.objects.map(({ id }) => id).sort();
    found.stop();
    return ids;
  };
  return { folder, put, begin, user, idsOf, connect };
}

test("files are shown as objects, and changes in an editor are followed", async () => {
  const { put, begin, user, idsOf, folder } = await setUp();
  put("instructions/Kind butler.md", "Be kind");
  put("skills/tea/SKILL.md", skillText("tea", "When somebody wants tea", "Boil water"));
  put("skills/notes.txt", "not a skill");
  await begin();
  expect(await idsOf("Instructions@1")).toEqual(["owner/instructions-Kind%20butler"]);
  expect(await idsOf("Skill@1")).toEqual(["owner/skill-tea"]);
  const butler = user.object("owner/instructions-Kind%20butler", "Instructions@1");
  const tea = user.object("owner/skill-tea", "Skill@1");
  expect(await butler.outs.text.get()).toBe("Be kind");
  expect(await tea.outs.description.get()).toBe("When somebody wants tea");
  expect(await tea.outs.folder.get()).toBe(join(folder, "skills", "tea"));

  put("instructions/Kind butler.md", "Be very kind");
  await until(async () => (await butler.outs.text.get()) === "Be very kind");
  put("instructions/New.md", "x");
  await until(async () => (await idsOf("Instructions@1")).length === 2);
  rmSync(join(folder, "instructions", "New.md"));
  await until(async () => (await idsOf("Instructions@1")).length === 1);
});

test("a file that is away for a moment keeps its object and its links", async () => {
  const { put, begin, user, folder } = await setUp({ everyMs: 100_000 });
  put("instructions/a.md", "one");
  const files = await begin();
  let removed = 0;
  user.discover("Instructions@1").on("removed", () => removed++);
  rmSync(join(folder, "instructions", "a.md"));
  await files.look();
  put("instructions/a.md", "two!");
  await files.look();
  expect(removed).toBe(0);
  expect(await user.object("owner/instructions-a", "Instructions@1").outs.text.get()).toBe("two!");
});

test("they are saved to the file, but not over what somebody else has written", async () => {
  const { put, begin, user, folder } = await setUp();
  put("instructions/a.md", "one");
  await begin();
  const a = user.object("owner/instructions-a", "Instructions@1");
  const version = (await a.outs.version.get())!;
  await a.calls.save({ text: "two", version });
  expect(readFileSync(join(folder, "instructions", "a.md"), "utf8")).toBe("two");
  expect(await a.outs.text.get()).toBe("two");
  await expect(a.calls.save({ text: "three", version })).rejects.toThrow("changed it since");
  await a.calls.save({ text: "three" });
  expect(await a.outs.text.get()).toBe("three");
});

test("what is removed goes to the trash", async () => {
  const { put, begin, user, idsOf, folder } = await setUp();
  put("skills/tea/SKILL.md", skillText("tea", "Tea", "Boil"));
  put("skills/tea/boil.ts", "1");
  await begin();
  await user.object("owner/skill-tea", "Skill@1").calls.remove();
  expect(await idsOf("Skill@1")).toEqual([]);
  expect(existsSync(join(folder, "skills", "tea"))).toBe(false);
  const [name] = readdirSync(join(folder, "trash"));
  expect(readdirSync(join(folder, "trash", name!)).sort()).toEqual(["SKILL.md", "boil.ts"]);
});

test("a folder that may not be changed, and a skill without the permission `code`", async () => {
  const closed = await setUp({ canEdit: false });
  closed.put("instructions/a.md", "one");
  await closed.begin();
  const a = closed.user.object("owner/instructions-a", "Instructions@1");
  await expect(a.calls.save({ text: "x" })).rejects.toThrow("can only be read");
  await expect(a.calls.remove()).rejects.toThrow("can only be read");
  expect(await a.outs.canEdit.get()).toBe(false);

  const gate = {
    enter: (session: Session) => session.admit({ client: session.uid }),
    leave: () => {},
    permissionsOf: ({ client }: { client: string }) => (client === "user" ? { ...NOTHING, read: ["*"], control: ["*"] } : EVERYTHING),
  } as unknown as Gate;
  const broker = new Broker({ onWarning: () => {}, gate });
  const { put, begin, user, folder } = await setUp({}, broker);
  put("skills/tea/SKILL.md", skillText("tea", "Tea", "Boil"));
  put("instructions/a.md", "one");
  await begin();
  const tea = user.object("owner/skill-tea", "Skill@1");
  await expect(tea.calls.save({ text: "x" })).rejects.toThrow("`code`");
  await expect(tea.calls.remove()).rejects.toThrow("`code`");
  expect(readFileSync(join(folder, "skills", "tea", "SKILL.md"), "utf8")).toContain("Boil");
  await user.object("owner/instructions-a", "Instructions@1").calls.save({ text: "two" });
});

test("new ones are made as files, and never outside the folder", async () => {
  const { begin, folder } = await setUp();
  const files = await begin();
  expect(await files.create("instructions", "Rolig hjælper: 1", "x")).toBe("owner/instructions-Rolig%20hj%C3%A6lper%201");
  expect(await files.create("instructions", "../../up", "x")).toBe("owner/instructions-up");
  expect(await files.create("skill", "Blødkogte æg", "x")).toBe("owner/skill-bloedkogte-aeg");
  expect(readdirSync(join(folder, "instructions")).sort()).toEqual(["Rolig hjælper 1.md", "up.md"]);
  await expect(files.create("instructions", "up", "y")).rejects.toThrow("already");
  for (const name of ["", "..", "CON"]) await expect(files.create("instructions", name, "x")).rejects.toThrow("another name");
});

test("the description of a skill", () => {
  expect(aboutSkill(skillText("a", 'Say "hi": always', "x"))).toEqual({ description: 'Say "hi": always', problem: "" });
  expect(aboutSkill("---\r\ndescription: >\r\n  Two\r\n  lines\r\n---\r\nx").description).toBe("Two lines");
  expect(aboutSkill("# No head").problem).toContain("It must begin");
  expect(aboutSkill("---\nname: a\n---\n").problem).toContain("no description");
  expect(aboutSkill("---\n: [\n---\n").problem).not.toBe("");
  expect(skillName("Åse's Café!")).toBe("aase-s-cafe");
});
