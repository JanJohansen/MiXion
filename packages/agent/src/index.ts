// Offers a harness type: offerHarness(hub, { name: "Pi", type: "pi.Harness", program })
// The program only does the turns. The ports, the queue, the entries and what happens after a restart
// are the same for all of them (DESIGN 14.7).

import type { Hub } from "@mixion/sdk";
import { Agents } from "./agents";
import { House } from "./house";
import type { HarnessProgram } from "./program";
import { HarnessRunner } from "./harness";
import { Sessions } from "./session-log";

export { type FilesOptions, requireCode, SharedFiles, shareFiles, skillText } from "./files";
export { People } from "./people";
export { effortOf } from "./model";
export { Pictures } from "./pictures";
export { newId } from "./session-log";
export * from "./entries";
export { DashboardAuthor } from "./dashboard-author";
export { ABOUT_FLOWS, FlowAuthor, type FlowMode } from "./flow-author";
export { ABOUT_TOOLS, accessTo, fitValue, House, type Rules } from "./house";
export type * from "./program";

export interface HarnessOptions {
  /** What people call it. */
  name: string;
  /** The name of the harness type, such as "pi.Harness". */
  type: string;
  program: HarnessProgram;
  /** It can use tools, so it may read and change other objects for its agents. */
  usesTools?: boolean;
  /** How often an answer is saved while it is being written. */
  saveMs?: number;
  /** How long it waits before it tries again, while the session manager is away. */
  retryMs?: number;
}

export async function offerHarness(hub: Hub, { name, type, program, usesTools = false, saveMs = 1000, retryMs }: HarnessOptions): Promise<void> {
  const agents = new Agents(hub);
  const sessions = new Sessions(hub, retryMs);
  const house = usesTools ? new House(hub) : null;
  await house?.ready();
  const id = await hub.defineType({
    name: type,
    version: 1,
    extends: "Harness@1",
    description: `Works with a session, with ${name}`,
    ...(usesTools && { tags: ["tools"] }),
  });
  // The earlier ones have come back when this is done.
  await hub.offer(id, { label: name, category: "AI", persist: true }, (node) => {
    const runner = new HarnessRunner(hub, node as never, agents, sessions, house, program, saveMs);
    runner.begin();
    return () => runner.close();
  });
}
