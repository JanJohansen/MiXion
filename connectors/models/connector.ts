// Shares each model server in the settings, with the models that it has (DESIGN 14.8).

import type { Hub } from "@mixion/sdk";
import { startGateway, type Target } from "./gateway";
import { baseOf, isOnThisMachine, onlyThese, readModels } from "./servers";

export interface ServerSettings {
  name: string;
  address: string;
  key?: string;
  only?: string[];
}
export interface Options {
  /** How often the models are read: from this machine, and from others. */
  nearMs?: number;
  farMs?: number;
}

/** A question does not ask again whether the server is there, if that was known just before. */
const FRESH_MS = 5000;

export async function startConnector(
  hub: Hub,
  servers: Record<string, ServerSettings>,
  { nearMs = 15_000, farMs = 10 * 60_000 }: Options = {},
): Promise<{ stop(): void }> {
  const targets = new Map<string, Target>();
  const gateway = startGateway(targets);
  const timers: ReturnType<typeof setInterval>[] = [];

  for (const [id, { name, address, key = "", only = [] }] of Object.entries(servers)) {
    const { outs, calls } = await hub.share("ModelProvider@1", { key: id, name: name.trim() || id });
    const fail = (problem: string) => {
      outs.url.set("");
      outs.models.set({});
      outs.problem.set(problem);
    };
    outs.format.set("openai");
    let base: string;
    try {
      base = baseOf(address);
    } catch (error) {
      const problem = error instanceof TypeError ? `${address || "Nothing"} is not an address` : (error as Error).message;
      fail(problem);
      calls.prepare.handle(() => {
        throw new Error(problem);
      });
      continue;
    }
    const isNear = isOnThisMachine(base);
    if (key) targets.set(id, { base, key });
    outs.needsToken.set(key !== "");
    const isOpen = key !== "" && !isNear && base.startsWith("http:");
    outs.warning.set(isOpen ? "The key is sent without encryption, so others on the network can read it. Use https if the server can" : "");

    let readAt = 0;
    let reading: Promise<void> | null = null;
    const read = () =>
      (reading ??= (async () => {
        try {
          outs.models.set(onlyThese(await readModels(base, key), only));
          outs.url.set(key ? gateway.urlOf(id) : base);
          outs.problem.set("");
          readAt = Date.now();
        } catch (error) {
          readAt = 0;
          fail(describe(error as Error, address));
        }
        reading = null;
      })());
    calls.prepare.handle(async () => {
      if (Date.now() - readAt > (isNear ? FRESH_MS : farMs)) await read();
      if (outs.problem.value) throw new Error(outs.problem.value);
      return { isReady: true };
    });
    calls.token.handle(() => {
      if (!key) throw new Error("It needs no token");
      return { token: gateway.newToken() };
    });
    void read();
    timers.push(
      setInterval(() => {
        // One that did not answer is tried more often.
        if (isNear || !readAt || Date.now() - readAt >= farMs) void read();
      }, nearMs),
    );
  }

  return {
    stop() {
      timers.forEach(clearInterval);
      void gateway.stop();
    },
  };
}

function describe({ name, message, ...error }: Error & { code?: string }, address: string): string {
  if (name === "TimeoutError" || error.code) return `Nothing answers at ${address}. It may not be running`;
  return name === "SyntaxError" ? "It does not have the format of OpenAI" : message;
}
