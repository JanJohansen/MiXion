// What the tests of the connector have in common. They are in two files, since they wait a lot and
// files run side by side.

import { createHub } from "@mixion/sdk";
import { startConnector } from "../connector";

export const FAKE = [process.execPath, `${import.meta.dir}/fake.ts`];
export const LONG = { withinMs: 8000 };

export const cleanUps: (() => unknown)[] = [];
/** For afterEach in each file. */
export async function cleanUp(): Promise<void> {
  for (const action of cleanUps.splice(0).reverse()) await action();
}

/** A port that nobody uses. */
export function freePort(): number {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = server.port!;
  void server.stop(true);
  return port;
}

export async function start({ port = freePort(), options = "", ...rest }: { port?: number; options?: string; [name: string]: unknown } = {}) {
  const hub = createHub({ uid: "plugin-seppia" });
  cleanUps.push(() => hub.close());
  const connector = await startConnector(hub, {
    model: "qwen.gguf",
    program: "seppia",
    context: 0,
    port,
    options,
    command: FAKE,
    log: () => {},
    pollMs: 50,
    retryMs: 50,
    ...rest,
  });
  cleanUps.push(() => connector.stop());
  const server: any = hub.object("plugin-seppia/server");
  const ask = () => fetch(`http://127.0.0.1:${port}/pid`).then((answer) => answer.json()) as Promise<any>;
  return { server, port, ask, connector };
}

/** Somebody else starts it. */
export async function startOutside(port: number): Promise<Bun.Subprocess> {
  const child = Bun.spawn([...FAKE, "serve", "other.gguf", "--port", String(port)], { stdout: "ignore" });
  cleanUps.push(() => child.kill());
  while (!(await fetch(`http://127.0.0.1:${port}/pid`).catch(() => null))) await Bun.sleep(20);
  return child;
}

export const isGone = (port: number) =>
  fetch(`http://127.0.0.1:${port}/health`).then(
    () => false,
    () => true,
  );
