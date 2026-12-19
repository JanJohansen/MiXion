import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { offerSessions, shareFiles } from "@mixion/agent";
import { createHub } from "@mixion/sdk";
import { pi } from "./pi";

const { config = "" } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}") as { config?: string };
const folder = process.env.MIXION_DATA ?? join(import.meta.dir, "data");
const configFolder = config ? resolve(config.replace(/^~(?=$|[\\/])/, homedir())) : join(folder, "config");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-pi",
  name: process.env.MIXION_NAME ?? "Pi",
  key: process.env.MIXION_KEY,
  wants: { share: ["pi.*", "Session", "Harness", "Skill"], read: ["*"], control: ["ModelProvider"], act: ["*"] },
});

// What an agent runs inherits the environment, so MiXion's keys must not be in it.
for (const name of Object.keys(process.env)) if (name.startsWith("MIXION_")) delete process.env[name];
// `pi install` in a command is this Pi, and not another one on the machine.
process.env.PI_CODING_AGENT_DIR = configFolder;
process.env.PATH = [join(import.meta.dir, "node_modules", ".bin"), process.env.PATH].join(delimiter);
// The house must work without the internet, and nothing here needs to know about new versions.
process.env.PI_OFFLINE = "1";

const program = pi({ folder, config: configFolder, onWarning: (text) => hub.onWarning(text) });
// What Pi has taught itself can be used by other agents. Somebody else's Pi is not ours to change.
await shareFiles(hub, { folder: configFolder, kinds: ["skill"], canEdit: !config, trash: join(folder, "trash") });
await offerSessions(hub, { name: "Pi", type: "pi.Session", program, usesTools: true, folder });
