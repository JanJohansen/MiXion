// The program in Python, which only pretends to have a model, and the rules for the graphics card.

import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { ModelList, sampleId, writeWav } from "@mixion/speech";
import { cardIn, reasonAgainst } from "../card";
import { startConnector } from "../connector";
import { findPlace } from "../install";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

test("it starts only when the card has room, and is not busy", () => {
  expect(cardIn("19456, 14\n")).toEqual({ free: 19_456, busy: 14 });
  expect(cardIn("8000, [N/A]\n1000, 5")).toEqual({ free: 8000, busy: 0 });
  expect(cardIn("")).toEqual(null);
  expect(cardIn("No devices were found")).toEqual(null);
  expect(reasonAgainst({ free: 19_456, busy: 14 }, 6)).toBe("");
  expect(reasonAgainst({ free: 3210, busy: 0 }, 6)).toBe("The graphics card has 3.2 GB of free memory, and 6 GB are needed");
  expect(reasonAgainst({ free: 19_456, busy: 97 }, 6)).toBe("The graphics card is busy with something else (97%)");
  expect(reasonAgainst(null, 6)).toContain("No graphics card");
});

/** On Windows, one that only opens a shop can have the same name. */
const python = ["python3", "python"]
  .map((name) => Bun.which(name))
  .find((path) => path && Bun.spawnSync([path, "-c", "print(1)"]).stdout.toString().trim() === "1");

function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "mixion-omnivoice-"));
  cleanUps.push(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return folder;
}

test.skipIf(!python)("the program in Python speaks, learns a voice, and stops with the connector", async () => {
  const data = newFolder();
  const hub = createHub();
  cleanUps.push(() => hub.close());
  const connector = await startConnector(hub, {
    python: python!,
    freeMemory: 6,
    data,
    log: () => {},
    card: async () => ({ free: 20_000, busy: 0 }),
    extra: ["--pretend"],
  });
  cleanUps.push(() => connector.stop());
  const models = new ModelList(hub, "TextToSpeechModel@1");
  cleanUps.push(() => models.stop());
  const model = await models.use(null);
  expect(model.name).toBe("OmniVoice");
  const wav = writeWav({ sampleRate: 8000, channels: 1, samples: new Int16Array(8) });
  const voice = { id: sampleId(wav, "Blåbær."), text: "Blåbær.", wav: () => wav, settings: {} };
  let count = 0;
  for await (const { sampleRate, samples } of model.speak("Hello", voice)) {
    expect(sampleRate).toBe(24_000);
    count += samples.length;
  }
  expect(count).toBe(2400);
  await model.learn(voice);
  expect(readFileSync(join(data, `samples/${voice.id}.pretended`), "utf8").length).toBeGreaterThan(5);
});

test("without an installation it says what is missing", async () => {
  const data = newFolder();
  expect(await findPlace(join(data, "python"))).toBeNull();
  const hub = createHub({ uid: "plugin-omnivoice" });
  cleanUps.push(() => hub.close());
  const connector = await startConnector(hub, { python: "", freeMemory: 6, data, log: () => {} });
  cleanUps.push(() => connector.stop());
  const model = hub.object("plugin-omnivoice/omnivoice", "TextToSpeechModel@1");
  await waitFor(model.outs.status, "missing");
  expect(await model.outs.needs.get()).toContain("may not be used commercially");
});
