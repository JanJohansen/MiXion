// Pi with a real model: what it does with a lamp, with a no, and when it extends itself.
import { readdirSync } from "node:fs";
import { ask, data, page, play } from "./stage.mjs";

await play(async () => {
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await page.getByRole("button", { name: "Create" }).click();

  await ask("Which things can you see in my home?");
  await ask("Turn on the garden lamp, please");
  await ask("Tænd lampen i køkkenet");
  await ask("Is the garden lamp on now? And what is the temperature outside?");
  await ask("Save a note in a file, note.txt, that says: buy milk", () => "No");
  await ask("OK, you may do it now");
  await ask("Give yourself a new tool called dice, that rolls a dice with the number of sides that it is given");
  await ask("Roll a dice with 20 sides, with your new tool");
  await ask("Make yourself a skill, so that you always answer with a short poem when I ask about the weather");
  await ask("How is the weather?");
  const works = `${data}/plugins/pi/work`;
  for (const name of readdirSync(works)) console.log(`\nIts folder ${name}: ${readdirSync(`${works}/${name}`).join(", ")}`);
  const config = `${data}/plugins/pi/config`;
  console.log(`Its configuration: ${readdirSync(config, { recursive: true }).filter((name) => !name.includes("node_modules")).join(", ")}`);
});
