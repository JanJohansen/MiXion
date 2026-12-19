// Lets a harness run conversations: offerSessions(hub, { name: "Pi", type: "pi.Session", program })
// The harness only translates. The ports, the queue, the messages and what happens after a restart
// are the same for all of them (DESIGN 14.7).

import { join } from "node:path";
import type { Hub } from "@mixion/sdk";
import { Agents } from "./agents";
import { House } from "./house";
import type { HarnessProgram } from "./program";
import { SessionRunner } from "./runner";

export { type FilesOptions, requireCode, SharedFiles, shareFiles, skillText } from "./files";
export { People } from "./people";
export { effortOf } from "./model";
export { shorten } from "./runner";
export { DashboardAuthor } from "./dashboard-author";
export { ABOUT_FLOWS, FlowAuthor, type FlowMode } from "./flow-author";
export { ABOUT_TOOLS, accessTo, fitValue, House, type Rules } from "./house";
export type * from "./program";

export interface HarnessOptions {
  /** What people call it. */
  name: string;
  /** The type of its conversations, such as "pi.Session". Each harness must have its own. */
  type: string;
  program: HarnessProgram;
  /** It can use tools, so it may read and change other objects for its agents. */
  usesTools?: boolean;
  /** Where the pictures that people send are kept. Without it, none can be sent. */
  folder?: string;
  /** How often an answer is saved while it is being written. */
  saveMs?: number;
}

export async function offerSessions(hub: Hub, { name, type, program, usesTools = false, folder, saveMs = 1000 }: HarnessOptions): Promise<void> {
  const agents = new Agents(hub);
  const house = usesTools ? new House(hub) : null;
  await house?.ready();
  const id = await hub.defineType({
    name: type,
    version: 1,
    extends: "Session@1",
    description: `A conversation that ${name} runs`,
  });
  // The earlier conversations have come back when this is done.
  await hub.offer(id, { label: `Conversation with ${name}`, category: "AI", persist: true }, async (node) => {
    const runner = new SessionRunner(hub, node as never, agents, house, program, saveMs, folder ? join(folder, "pictures") : "");
    await runner.begin();
    return () => {
      runner.close();
      void runner.forget();
    };
  });
  await hub.share("Harness@1", { key: "harness", name, outs: { sessionType: id, usesTools } });
}
