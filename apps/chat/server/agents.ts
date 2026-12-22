import { isEqual, MixionError } from "@mixion/core";
import type { Hub } from "@mixion/sdk";

/** Lets others create agents. The hub saves them. */
export async function offerAgents(hub: Hub): Promise<void> {
  await hub.offer("Agent@1", { label: "Agent", category: "AI", persist: true }, (agent) => {
    const { ins, outs, calls } = agent;
    outs.agent.set(agent.id);
    outs.isTrusted.set(outs.isTrusted.value ?? false);
    calls.trust.handle(({ isTrusted }, { may }) => {
      if (isTrusted && !may.includes("system")) {
        throw new MixionError("denied", "This needs the permission `system`");
      }
      outs.isTrusted.set(isTrusted);
    });
    // Somebody trusted it as it was, and not as others have made it since.
    for (const port of [ins.instructions, ins.folder, ins.languageModel, ins.harnessType, ins.accessRules, ins.ownTools, ins.flows, ins.skills]) {
      let before = port.value;
      port.onChange((value: unknown) => {
        if (!isEqual(before, value)) outs.isTrusted.set(false);
        before = value as typeof before;
      });
    }
    calls.rename.handle(({ name }) => agent.rename({ name: name.trim() || "Agent" }));
  });
}
