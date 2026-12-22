// Reads agents. A harness does this for each turn, so a change applies from the next one.

import { isEqual, MixionError } from "@mixion/core";
import type { Discovery, Hub } from "@mixion/sdk";
import type { DefinitionOf } from "@mixion/sdk";
import type { FlowMode } from "./flow-author";
import type { Rules } from "./house";
import type { Access, Definition, SkillFolder } from "./program";

/** What an agent may do now, before its access rules have become tools. */
export interface AgentAccess extends Omit<Access, "tools"> {
  rules: Rules;
  flows: FlowMode;
  /** Chosen skills that cannot be used, with the reason. */
  missing: { id: string; problem: string }[];
}

export class Agents {
  readonly #found: Discovery<DefinitionOf<"Agent@1">>;
  #skills: Discovery<DefinitionOf<"Skill@1">> | null = null;

  constructor(readonly hub: Hub) {
    this.#found = hub.discover("Agent@1", { internal: true }); // Also those in flows.
  }

  /** What the harness type needs to begin. If it changes, the harness type begins again. */
  async read(id: string): Promise<Definition> {
    if (!id) throw new MixionError("invalid_value", "This session has no agent. Choose one");
    await this.#found.ready;
    const agent = this.#found.objects.find((object) => object.id === id);
    if (!agent) throw new MixionError("not_found", `There is no agent ${id}. Choose another one`);
    const [model, instructions, thinking] = await Promise.all([
      agent.ins.languageModel.get(),
      agent.ins.instructions.get(),
      // An agent that an earlier version shares does not have it.
      agent.has("ins.thinking") ? agent.ins.thinking.get() : "",
    ]);
    const { name } = agent.descriptor;
    if (!model) throw new MixionError("invalid_value", `${name} has no model yet`);
    return { name, model, instructions: instructions ?? "", thinking: thinking ?? "" };
  }

  /** As people know it. */
  nameOf = (id: string): string => this.#found.objects.find((object) => object.id === id)?.descriptor.name ?? "The agent";

  /** What the agent may do now. Without an agent, that is nothing. */
  async readAccess(id: string): Promise<AgentAccess> {
    await this.#found.ready;
    const agent = this.#found.objects.find((object) => object.id === id);
    if (!agent) return { ownTools: "off", folder: "", rules: {}, flows: "off", skills: [], missing: [] };
    const { ins, outs } = agent;
    const [rules, flows, ownTools, folder, chosen, isTrusted] = await Promise.all([
      ins.accessRules.get(),
      // An agent that an earlier version shares does not have it.
      agent.has("ins.flows") ? ins.flows.get() : ("off" as const),
      ins.ownTools.get(),
      ins.folder.get(),
      ins.skills.get(),
      outs.isTrusted.get(),
    ]);
    const own = ownTools === "ask" && isTrusted ? "on" : (ownTools ?? "off");
    return { rules: rules ?? {}, flows: flows ?? "off", ownTools: own, folder: folder ?? "", ...(await this.#readSkills(chosen ?? [])) };
  }

  async #readSkills(ids: readonly string[]): Promise<Pick<AgentAccess, "skills" | "missing">> {
    const skills: SkillFolder[] = [];
    const missing: AgentAccess["missing"] = [];
    if (ids.length === 0) return { skills, missing };
    this.#skills ??= this.hub.discover("Skill@1");
    await this.#skills.ready;
    for (const id of new Set(ids)) {
      const skill = this.#skills.objects.find((object) => object.id === id);
      if (!skill?.descriptor.online) {
        missing.push({ id, problem: "It is not there any more" });
        continue;
      }
      const [folder, problem] = await Promise.all([skill.outs.folder.get(), skill.outs.error.get()]);
      if (folder && !problem) skills.push({ name: skill.descriptor.name, folder });
      else missing.push({ id: skill.descriptor.name, problem: problem || "It has no folder" });
    }
    return { skills, missing };
  }
}

export const isSame = (a: Definition, b: Definition) =>
  isEqual(a.model, b.model) && a.instructions === b.instructions && (a.thinking ?? "") === (b.thinking ?? "");
