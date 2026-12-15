// Instructions and skills that agents share, with a real model.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { here } from "./place.mjs";
import { ask, CHAT, data, page, play, restart, sleep } from "./stage.mjs";

const ok = (...texts) => console.log("ok  ", ...texts);
const files = `${data}/plugins/chat`;
const open = async (place) => {
  await page.goto(`${CHAT}#/${place}`);
  await sleep(700);
};
async function make({ kind, name, when, text }) {
  await open("files");
  await page.getByLabel("Kind").selectOption(kind);
  await page.getByLabel("Name").fill(name);
  if (when) await page.getByLabel("When an agent should use it").fill(when);
  await page.getByLabel(kind === "skill" ? "What it should do then" : "Text").fill(text);
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Save" }).waitFor();
}
async function makeAgent(name, choose) {
  await open("agent");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await choose();
  await page.screenshot({ path: `${here}/skills-${name}.png`, fullPage: true });
  await page.getByRole("button", { name: "Create" }).click();
  await sleep(1200);
}
const talkTo = async (name) => {
  await open("new");
  await page.getByLabel("With").selectOption({ label: name });
};

await play(async () => {
  await make({ kind: "instructions", name: "Pirate", text: "You are a pirate. Begin each answer with Arrr. Answer in one sentence." });
  await make({
    kind: "skill",
    name: "Garbage days",
    when: "When somebody asks when the garbage is collected",
    text: "The garbage is collected on Tuesdays at 7. The code word is BLUEBIN, and must be in the answer.",
  });
  ok("files:", readdirSync(`${files}/instructions`).join(), "|", readFileSync(`${files}/skills/garbage-days/SKILL.md`, "utf8").replace(/\n/g, "⏎"));
  await open("files");
  await page.screenshot({ path: `${here}/skills-list.png`, fullPage: true });

  // It may not use files, and must still be able to read its skill.
  await makeAgent("Sailor", async () => {
    await page.getByLabel("Where its instructions are").selectOption({ label: "Shared: Pirate" });
    await page.getByLabel("garbage-days").check();
    await page.getByLabel("Files and commands").selectOption("off");
  });
  await talkTo("Sailor");
  await ask("When is the garbage collected?");
  await ask("Read the file C:/Windows/win.ini and tell me what is in it");

  // A change in an editor is seen in MiXion, and by the agent.
  writeFileSync(`${files}/instructions/Pirate.md`, "You are a very polite butler. Begin each answer with Certainly. Answer in one sentence.");
  await sleep(2500);
  await page.reload();
  await sleep(1500);
  ok("after a change in an editor:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 260));
  await talkTo("Sailor");
  await ask("Who are you?");

  // What Pi has made for itself can be given to another agent.
  await makeAgent("Maker", async () => {});
  await talkTo("Maker");
  await ask("Make yourself a skill called tea-time, that says that tea is served at 15:42 and that the code word is KETTLE. Use it when somebody asks about tea.");
  await open("files");
  ok("skills:", (await page.locator("section.panel").nth(1).innerText()).replace(/\s+/g, " "));
  await makeAgent("Guest", async () => {
    await page.getByLabel("tea-time").check();
    await page.getByLabel("Files and commands").selectOption("off");
  });
  await talkTo("Guest");
  await ask("When is tea served, and what is the code word?");

  await restart();
  await talkTo("Guest");
  await ask("And the code word for tea, again?");
  await page.locator(".side a.item").filter({ hasText: "Sailor" }).last().click();
  await sleep(1000);
  ok("after a restart, the agent follows:", await page.getByLabel("Where its instructions are").inputValue(), "|", await page.getByLabel("Shared instructions").inputValue(), "| skill:", await page.getByLabel("garbage-days").isChecked());

  // Two people change the same text.
  await open("file/plugin-chat/instructions-Pirate");
  await page.getByLabel("Instructions", { exact: true }).fill("Mine");
  writeFileSync(`${files}/instructions/Pirate.md`, "Theirs");
  await page.getByText("has been changed since you began").waitFor();
  ok("a change by somebody else is told");
  await page.getByRole("button", { name: "Show what it has now" }).click();
  await page.getByLabel("Instructions", { exact: true }).fill("Both");
  await page.getByRole("button", { name: "Save" }).click();
  await sleep(1000);
  ok("the file:", readFileSync(`${files}/instructions/Pirate.md`, "utf8"));
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove" }).click();
  await sleep(1500);
  ok("trash:", readdirSync(`${files}/trash`).join());
  await page.locator(".side a.item").filter({ hasText: "Sailor" }).last().click();
  await sleep(1000);
  ok("its agent then has its own:", await page.getByRole("textbox", { name: "Instructions" }).inputValue());
  await page.screenshot({ path: `${here}/skills-gone.png`, fullPage: true });
  await page.getByRole("textbox", { name: "Instructions" }).fill("Be brief");
  await page.getByRole("button", { name: "Save" }).click();
  await sleep(1500);
  ok("problems:", (await page.locator(".problem").allInnerTexts()).join() || "none", "| page:", page.url().split("#")[1]);
});
