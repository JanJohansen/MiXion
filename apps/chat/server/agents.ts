import type { Hub } from "@mixion/sdk";

/** Lets others create agents. The hub saves them. */
export async function offerAgents(hub: Hub): Promise<void> {
  await hub.offer("Agent@1", { label: "Agent", category: "AI", persist: true }, (agent) => {
    agent.outs.agent.set(agent.id);
    agent.calls.rename.handle(({ name }) => agent.rename({ name: name.trim() || "Agent" }));
  });
}
