// Reads agents, and tells when they are changed.

import { isEqual, MixionError } from "@mixion/core";
import type { Discovery, Hub } from "@mixion/sdk";
import type { DefinitionOf } from "@mixion/sdk";
import type { FlowMode } from "./flow-author";
import type { Rules } from "./house";
import type { Access, Definition, SkillFolder } from "./program";

const PORTS = ["harness", "languageModel", "instructions", "thinking"] as const;
type Listener = (now: Definition) => void;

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
  readonly #watched = new Map<string, { listeners: Set<Listener>; stop: () => void }>();

  constructor(readonly hub: Hub) {
    this.#found = hub.discover("Agent@1", { internal: true }); // Also those in flows.
  }

  /** What a conversation needs. Nothing in it changes when the agent does. */
  async read(id: string | null): Promise<Definition> {
    if (!id) throw new MixionError("invalid_value", "A conversation needs an agent");
    await this.#found.ready;
    const agent = this.#found.objects.find((object) => object.id === id);
    if (!agent) throw new MixionError("not_found", `There is no agent ${id}`);
    const [harness, model, instructions, thinking] = await Promise.all([
      agent.ins.harness.get(),
      agent.ins.languageModel.get(),
      agent.ins.instructions.get(),
      // An agent that an earlier version shares does not have it.
      agent.has("ins.thinking") ? agent.ins.thinking.get() : "",
    ]);
    const { name } = agent.descriptor;
    if (!model) throw new MixionError("invalid_value", `${name} has no model yet`);
    return { name, harness: harness ?? "", model, instructions: instructions ?? "", thinking: thinking ?? "" };
  }

  /**
   * What the agent may do now. It is not a part of the definition, so that what is taken away is also
   * taken from the conversations that have begun. Without its agent, a conversation may do nothing.
   */
  async readAccess(id: string | null): Promise<AgentAccess> {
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
      const [folder, problem] = await Promise.all([skill.outs.folder.get(), skill.outs.problem.get()]);
      if (folder && !problem) skills.push({ name: skill.descriptor.name, folder });
      else missing.push({ id: skill.descriptor.name, problem: problem || "It has no folder" });
    }
    return { skills, missing };
  }

  /** Calls the listener with the agent when it is known, and each time it changes. The result ends it. */
  watch(id: string, listener: Listener): () => void {
    const watched = this.#watched.get(id) ?? this.#start(id);
    watched.listeners.add(listener);
    void this.read(id).then(
      (now) => watched.listeners.has(listener) && listener(now),
      () => {}, // It has been removed, or has no model any more. The conversation can go on.
    );
    return () => {
      watched.listeners.delete(listener);
      if (watched.listeners.size > 0 || this.#watched.get(id) !== watched) return;
      watched.stop();
      this.#watched.delete(id);
    };
  }

  #start(id: string) {
    const agent = this.hub.object(id, "Agent@1");
    const listeners = new Set<Listener>();
    const tell = (_: unknown, { stale }: { stale: boolean }) => {
      if (stale) return;
      void this.read(id).then(
        (now) => listeners.forEach((listener) => listener(now)),
        () => {},
      );
    };
    const stops = PORTS.map((port) => agent.ins[port].subscribe(tell));
    const watched = { listeners, stop: () => stops.forEach((stop) => stop()) };
    this.#watched.set(id, watched);
    return watched;
  }
}

export const isSame = (a: Definition, b: Definition) =>
  isEqual(a.model, b.model) && a.instructions === b.instructions && a.harness === b.harness && (a.thinking ?? "") === (b.thinking ?? "");
