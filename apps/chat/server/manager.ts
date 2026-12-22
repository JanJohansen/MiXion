// Starts conversations in any harness, lists them, and removes the old ones.

import { MixionError } from "@mixion/core";
import type { DefinitionOf, Hub, RemoteObject } from "@mixion/sdk";
import { findFitting, findOld, type SessionInfo } from "../shared/select";

const HOUR = 60 * 60 * 1000;
/** Pieces of many conversations can change at once. */
const TOGETHER_MS = 100;

export type Session = RemoteObject<DefinitionOf<"Session@1">>;
type Asking = Session | RemoteObject<DefinitionOf<"McpClient@1">>;

export interface Manager {
  /** Makes a conversation, without a question. `maySystem` is about whoever wants it. */
  open(
    agent: string,
    about: { startedBy: { client: string; node: string }; maySystem: boolean; ins?: { thinking?: string; readAloud?: "always" | "never" } },
  ): Promise<Session>;
  stop(): void;
}

export async function startManager(hub: Hub, { cleanUpMs = HOUR } = {}): Promise<Manager> {
  const { ins, outs, calls, events } = await hub.share("SessionManager@1", {
    key: "sessions",
    name: "Conversations",
    persist: true, // Its settings.
  });
  const harnesses = hub.discover("Harness@1");
  const agents = hub.discover("Agent@1", { internal: true }); // Also those in flows.

  const sessions = new Map<string, { session: Session; info: SessionInfo; stops: (() => void)[] }>();
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  const list = () => Object.fromEntries([...sessions].map(([id, { info }]) => [id, info]));
  const show = () => {
    showTimer ??= setTimeout(() => {
      showTimer = undefined;
      outs.sessions.set(list());
    }, TOGETHER_MS);
  };

  /** Tells others about each new request. What an earlier connection told is not new. */
  const watchRequests = ({ id: session, outs }: Asking) => {
    let asked = new Set<string>();
    return outs.requests.subscribe((requests, { stale }) => {
      for (const [id, { title }] of Object.entries(requests ?? {})) {
        if (!asked.has(id) && !stale) events.needsPerson.emit({ session, title });
      }
      asked = new Set(Object.keys(requests ?? {}));
    });
  };

  // Programs outside MiXion have no conversation here, but ask people too.
  const outside = new Map<string, () => void>();
  hub
    .discover("McpClient@1", { internal: true })
    .on("added", (agent) => outside.set(agent.id, watchRequests(agent)))
    .on("removed", ({ id }) => {
      outside.get(id)?.();
      outside.delete(id);
    });

  hub
    .discover("Session@1", { internal: true })
    .on("added", (session) => {
      // A node in a flow has a conversation of its own, which is there for as long as the node.
      const isNode = session.descriptor.internal;
      const info: SessionInfo = {
        title: session.descriptor.name,
        agent: "",
        agentName: "",
        provider: "",
        model: "",
        harness: session.id.slice(0, session.id.indexOf("/")),
        node: isNode ? session.id : "",
        state: "",
        lastUsed: 0,
        keep: isNode,
      };
      const change = (part: Partial<SessionInfo>) => {
        Object.assign(info, part);
        show();
      };
      const { ins, outs, events: theirs } = session;
      const stops = [
        ins.agent.subscribe((agent) => change({ agent: agent ?? "" })),
        ins.keep.subscribe((keep) => change({ keep: isNode || (keep ?? false) })),
        ins.startedBy.subscribe((startedBy) => change({ node: isNode ? session.id : (startedBy?.node ?? "") })),
        watchRequests(session),
        outs.state.subscribe((state, { stale }) => change({ state: stale ? "" : (state ?? "") })),
        outs.lastUsed.subscribe((time) => change({ lastUsed: time ?? 0 })),
        outs.definition.subscribe((definition) =>
          change({
            agentName: definition?.name ?? "",
            provider: definition?.model.provider ?? "",
            model: definition?.model.name ?? "",
          }),
        ),
        theirs.answered.subscribe(({ text }) => events.finished.emit({ session: session.id, text })),
      ];
      sessions.set(session.id, { session, info, stops });
      show();
    })
    .on("changed", (session) => {
      const found = sessions.get(session.id);
      if (!found || found.info.title === session.descriptor.name) return;
      found.info.title = session.descriptor.name;
      show();
    })
    .on("removed", ({ id }) => {
      for (const stop of sessions.get(id)?.stops ?? []) stop();
      sessions.delete(id);
      show();
    });

  /** One that can use tools, if the agent may use something. Otherwise, the simplest. */
  const firstFor = async (agent: RemoteObject<DefinitionOf<"Agent@1">>) => {
    const [accessRules, skills] = await Promise.all([agent.ins.accessRules.get(), agent.ins.skills.get()]);
    const needsTools = Object.keys(accessRules ?? {}).length > 0 || (skills ?? []).length > 0;
    const online = harnesses.objects.filter(({ descriptor }) => descriptor.online);
    const fits = await Promise.all(online.map(async ({ outs }) => (await outs.usesTools.get()) === needsTools));
    return online.find((_, index) => fits[index]) ?? online[0];
  };

  const open: Manager["open"] = async (id, { startedBy, maySystem, ins = {} }) => {
    await Promise.all([agents.ready, harnesses.ready]);
    const agent = agents.objects.find((object) => object.id === id);
    if (!agent) throw new MixionError("not_found", `There is no agent ${id}`);
    // The session only sees that we ask, and not for whom.
    if (!maySystem && (await agent.outs.isTrusted.get()) && (await agent.ins.ownTools.get()) !== "off") {
      throw new MixionError("denied", `Only those with the permission \`system\` may use ${agent.descriptor.name}`);
    }
    const wanted = await agent.ins.harness.get();
    const harness = wanted ? harnesses.objects.find((object) => object.id === wanted) : await firstFor(agent);
    if (!harness?.descriptor.online) {
      throw new MixionError("offline", wanted ? `The harness ${wanted} is not running` : "No harness is running");
    }
    const type = await harness.outs.sessionType.get();
    if (!type) throw new MixionError("offline", `${harness.descriptor.name} cannot start conversations`);
    const session = (await hub.create(type, { ins: { agent: id, startedBy, ...ins } })) as unknown as Session;
    events.started.emit({ session: session.id });
    return session;
  };
  calls.start.handle(async ({ agent, text, pictures = [], thinking = "", readAloud = "agent" }, { by, may, source, asker }) => {
    if (!text.trim() && pictures.length === 0) throw new MixionError("invalid_value", "The question is empty");
    const startedBy = { client: by.client, node: source?.split("#")[0] ?? "" };
    const ins = { ...(thinking && { thinking }), ...(readAloud !== "agent" && { readAloud }) };
    const session = await open(agent, { startedBy, maySystem: may.includes("system"), ins });
    try {
      await (asker ? session.as(asker) : session).calls.send({ text, ...(pictures.length > 0 && { pictures }) });
    } catch (error) {
      // Nobody asked for an empty conversation.
      await hub.removeObject(session.id).catch(() => {});
      throw error;
    }
    return { session: session.id };
  });

  const remove = async (ids: string[]): Promise<{ count: number }> => {
    let count = 0;
    for (const id of ids) {
      try {
        await hub.removeObject(id);
        count++;
      } catch (error) {
        hub.onWarning(`${id} could not be removed: ${(error as Error).message}`);
      }
    }
    return { count };
  };
  calls.remove.handle(({ select, unusedDays = 0, isTrial = false }) => {
    const ids = findFitting(list(), { select, unusedDays, now: hub.now() });
    return isTrial ? { count: ids.length } : remove(ids);
  });
  const cleanUp = () => {
    const keepDays = ins.keepDays.value ?? 30;
    // One that is not known yet has no time, and would look very old.
    const known = Object.fromEntries(Object.entries(list()).filter(([, { lastUsed }]) => lastUsed > 0));
    return remove(findOld(known, { keepDays, rules: ins.rules.value ?? {}, now: hub.now() }));
  };
  calls.cleanUp.handle(cleanUp);
  const timer = setInterval(() => void cleanUp(), cleanUpMs);
  return {
    open,
    stop() {
      clearInterval(timer);
      clearTimeout(showTimer);
    },
  };
}
