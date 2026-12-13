// bun mixion start                  starts the hub, the Host and all plugins
// bun mixion plugin new <name>      makes a plugin from the template

import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { startHost } from "./host";
import { createPlugin } from "./new-plugin";
import { Supervisor } from "./supervisor";

const ROOT = resolve(import.meta.dir, "../../..");
const USAGE = `bun mixion start [--port 7400] [--hub-port 7420] [--data data]
bun mixion plugin new <name>`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string", default: "7400" },
    "hub-port": { type: "string", default: "7420" },
    data: { type: "string", default: join(ROOT, "data") },
  },
});

const [command, ...rest] = positionals;
try {
  if (command === "start") await start();
  else if (command === "plugin" && rest[0] === "new" && rest[1]) newPlugin(rest[1]);
  else {
    console.log(USAGE);
    process.exit(command ? 1 : 0);
  }
} catch (error) {
  const { code, message } = error as { code?: string; message: string };
  console.error(code === "EADDRINUSE" ? `Port ${values.port} is in use. Is MiXion running already?` : message);
  process.exit(1);
}

async function start(): Promise<void> {
  const hubPort = values["hub-port"];
  // A process of its own, so that a faulty plugin or Host cannot stop it.
  const hub = new Supervisor({
    name: "hub",
    command: [
      process.execPath,
      fileURLToPath(import.meta.resolve("@mixion/hub/main")),
      ...["--port", hubPort, "--data", values.data],
    ],
    onStatus: (status, _, exitCode) => {
      if (status === "restarting" && exitCode === 2) process.exit(1); // The port is in use.
      if (status === "restarting") console.error("The hub stopped, and will be restarted");
    },
  });
  const host = await startHost({
    root: ROOT,
    hubUrl: `ws://127.0.0.1:${hubPort}`,
    port: Number(values.port),
  });
  console.log(`\nMiXion is running. Open ${host.url}/apps/explorer/\n`);

  let isStopping = false;
  const stop = async () => {
    if (isStopping) return;
    isStopping = true;
    await host.stop();
    await hub.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

function newPlugin(name: string): void {
  const folder = createPlugin(ROOT, name);
  console.log("Installing its dependencies");
  const result = Bun.spawnSync([process.execPath, "install"], { cwd: folder });
  if (result.exitCode !== 0) throw new Error(`bun install failed:\n${result.stderr}`);
  console.log(`Made ${relative(process.cwd(), folder)}. Start it with: bun mixion start`);
}
