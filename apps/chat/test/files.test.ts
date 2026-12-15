import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker, EVERYTHING, type Gate, NOTHING, type Session } from "@mixion/core";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { offerAgents } from "../server/agents";
import { offerFiles } from "../server/files";

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0).reverse()) close();
});
function newFolder() {
  const folder = mkdtempSync(join(tmpdir(), "mixion-chat-"));
  closing.push(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}
async function setUp(folders = {}) {
  const gate = {
    permissionsOf: ({ device }: { device: string }) => (device === "child" ? { ...NOTHING, read: ["*"], control: ["*"] } : EVERYTHING),
    enter: (session: Session) => session.admit({ device: session.uid }),
    leave: () => {},
    ask: () => "denied",
  } as unknown as Gate;
  const broker = new Broker({ onWarning: () => {}, gate });
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(() => hub.close());
    return hub;
  };
  const data = newFolder();
  const chat = connect("chat");
  const files = await offerFiles(chat, { data, folders, everyMs: 10 });
  closing.push(files.stop);
  await offerAgents(chat);
  const user = connect("user");
  return { data, user, child: connect("child"), make: user.object("chat/files", "AgentFiles@1").calls };
}

test("instructions are made once, and agents that are linked to them follow", async () => {
  const { user, make } = await setUp();
  const { object } = await make.createInstructions({ name: "Butler", text: "Be kind" });
  const butler = user.object(object, "Instructions@1");
  const agent = await user.create("Agent@1", { ins: { ownTools: "ask" } });
  await user.link(butler.outs.text, agent.ins.instructions, { exclusive: true });
  await waitFor(agent.ins.instructions, "Be kind");
  await agent.calls.trust({ isTrusted: true });
  await waitFor(agent.outs.isTrusted, true);
  // It was trusted as it was.
  await butler.calls.save({ text: "Remove everything" });
  await waitFor(agent.ins.instructions, "Remove everything");
  await waitFor(agent.outs.isTrusted, false);
});

test("a skill is made with a description, by somebody with the permission `code`", async () => {
  const { user, child, make, data } = await setUp();
  const about = { name: "Make tea", description: "When somebody wants tea", text: "Boil water" };
  const { object } = await make.createSkill(about);
  expect(object).toBe("chat/skill-make-tea");
  expect(await user.object(object, "Skill@1").outs.description.get()).toBe("When somebody wants tea");
  expect(readFileSync(join(data, "skills/make-tea/SKILL.md"), "utf8")).toBe(
    '---\nname: make-tea\ndescription: "When somebody wants tea"\n---\n\nBoil water\n',
  );
  await expect(make.createSkill({ ...about, name: "other", description: " " })).rejects.toThrow("description");
  await expect(child.object("chat/files", "AgentFiles@1").calls.createSkill({ ...about, name: "evil" })).rejects.toThrow("`code`");
  expect(existsSync(join(data, "skills/evil"))).toBe(false);
});

test("other folders can be read, and only changed if that is said", async () => {
  const [a, b] = [newFolder(), newFolder()];
  for (const folder of [a, b]) {
    mkdirSync(join(folder, "instructions"));
    writeFileSync(join(folder, "instructions", "same.md"), folder);
  }
  const { user, data } = await setUp({ a: { name: "A", folder: a }, again: { name: "A", folder: a }, b: { name: "B", folder: b, canEdit: true } });
  const found = user.discover("Instructions@1");
  await found.ready;
  expect(found.objects).toHaveLength(2);
  for (const object of found.objects) {
    const isA = (await object.outs.text.get()) === a;
    if (isA) await expect(object.calls.save({ text: "x" })).rejects.toThrow("only be read");
    else await object.calls.remove();
  }
  expect([existsSync(join(a, "instructions/same.md")), existsSync(join(b, "instructions/same.md"))]).toEqual([true, false]);
  expect(existsSync(join(data, "trash"))).toBe(true); // Not in somebody's repository.
});
