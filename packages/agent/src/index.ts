// Lets a harness run conversations: offerSessions(hub, { name: "Pi", type: "pi.Session", program })
// The harness only translates. The ports, the queue, the messages and what happens after a restart
// are the same for all of them (DESIGN 14.7).

import type { Hub } from "@mixion/sdk";
import { Agents } from "./agents";
import type { HarnessProgram } from "./program";
import { SessionRunner } from "./runner";

export type { Answer, Conversation, Definition, HarnessProgram, Message, Question, ReadyModel } from "./program";

export interface HarnessOptions {
  /** What people call it. */
  name: string;
  /** The type of its conversations, such as "pi.Session". Each harness must have its own. */
  type: string;
  program: HarnessProgram;
  /** How often an answer is saved while it is being written. */
  saveMs?: number;
}

export async function offerSessions(hub: Hub, { name, type, program, saveMs = 1000 }: HarnessOptions): Promise<void> {
  const agents = new Agents(hub);
  const id = await hub.defineType({
    name: type,
    version: 1,
    extends: "Session@1",
    description: `A conversation that ${name} runs`,
  });
  // The earlier conversations have come back when this is done.
  await hub.offer(id, { label: `Conversation with ${name}`, category: "AI", persist: true }, async (node) => {
    const runner = new SessionRunner(hub, node as never, agents, program, saveMs);
    await runner.begin();
    return () => runner.close();
  });
  await hub.share("Harness@1", { key: "harness", name, outs: { sessionType: id } });
}
