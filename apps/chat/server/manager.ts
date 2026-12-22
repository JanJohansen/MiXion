// Owns the sessions (DESIGN 14.7): creates them, gives each a harness, adds entries to them, lists
// them, and removes the old ones.

import { mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { forEverybody, type NewEntry, type SessionEntry } from "@mixion/agent";
import { type Identity, MixionError } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject, RemoteObject } from "@mixion/sdk";
import { findFitting, findOld, type SessionInfo } from "../shared/select";
import { type SessionAbout, SessionFiles } from "./session-files";

const HOUR = 60 * 60 * 1000;
/** Values of many sessions can change at once. */
const TOGETHER_MS = 100;
/** How long a harness that nobody uses is kept. */
const IDLE_MS = 30 * 60 * 1000;
/** How long a new harness may take to begin. */
const CLAIM_MS = 15_000;
/** How long it may take before a new object has been found. */
const FOUND_MS = 5000;
const LONGEST_TITLE = 60;
/** Without a history of its own, a reader gets this many of the latest entries. */
const LATEST = 200;
/** In characters. The hub refuses a message above 1 MB, and a character can take 6 bytes. */
const WHOLE_PART = 150_000;

export type Harness = RemoteObject<DefinitionOf<"Harness@1">>;
type Asking = Harness | RemoteObject<DefinitionOf<"McpClient@1">>;
type Agent = RemoteObject<DefinitionOf<"Agent@1">>;

interface Session {
  id: string;
  files: SessionFiles;
  about: SessionAbout;
  object: OwnedObject<DefinitionOf<"Session@1">>;
  info: SessionInfo;
}

/** A harness, whoever has created it. */
interface Found {
  harness: Harness;
  status: string;
  isQueueEmpty: boolean;
  /** Since when nobody has used it. */
  idleSince: number;
  stops: (() => void)[];
}

interface HarnessType {
  /** With its version, as it is created. */
  id: string;
  /** As agents name it, such as "pi.Harness". */
  name: string;
  usesTools: boolean;
}

export interface NewSession {
  agent: string;
  startedBy: { client: string; user?: string; node: string };
  /** Whoever wants it has the permission `system`. */
  maySystem: boolean;
  thinking?: string;
  readAloud?: SessionAbout["readAloud"];
}

export interface Manager {
  /** Creates a session with a harness, without a message. */
  create(about: NewSession): Promise<{ session: string; harness: Harness }>;
  /** The harness of a session, which is created if there is none. */
  open(session: string): Promise<Harness>;
  entries(session: string): SessionEntry[];
  remove(session: string): Promise<void>;
  stop(): void;
}

export interface ManagerOptions {
  /** Where the sessions are, each in a folder of its own. */
  folder: string;
  cleanUpMs?: number;
  idleMs?: number;
}

const nameOf = (type: string) => type.slice(0, type.lastIndexOf("@"));

export async function startManager(hub: Hub, { folder: given, cleanUpMs = HOUR, idleMs = IDLE_MS }: ManagerOptions): Promise<Manager> {
  const folder = resolve(given);
  mkdirSync(folder, { recursive: true });
  const { ins, outs, calls, events } = await hub.share("SessionManager@1", {
    key: "sessions",
    name: "Sessions",
    persist: true, // Its settings.
  });

  const sessions = new Map<string, Session>();
  const found = new Map<string, Found>();
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  const list = () => Object.fromEntries([...sessions].map(([id, { info }]) => [id, info]));
  const show = () => {
    showTimer ??= setTimeout(() => {
      showTimer = undefined;
      outs.sessions.set(list());
    }, TOGETHER_MS);
  };
  const get = (id: string): Session => {
    const session = sessions.get(id);
    if (!session) throw new MixionError("not_found", `There is no session ${id}`);
    return session;
  };

  // --- Agents, whose names and models are in the list ---

  const agents = hub.discover("Agent@1", { internal: true }); // Also those in flows.
  const agentStops = new Map<string, () => void>();
  const models = new Map<string, { provider: string; model: string }>();
  const showAgent = (id: string) => {
    const agent = agents.objects.find((object) => object.id === id);
    for (const session of sessions.values()) if (session.about.agent === id) refresh(session, agent);
  };
  agents
    .on("added", (agent) => {
      const stop = agent.ins.languageModel.subscribe((model) => {
        models.set(agent.id, { provider: model?.provider ?? "", model: model?.name ?? "" });
        showAgent(agent.id);
      });
      agentStops.set(agent.id, stop);
    })
    .on("changed", ({ id }) => showAgent(id))
    .on("removed", ({ id }) => {
      agentStops.get(id)?.();
      agentStops.delete(id);
      models.delete(id);
    });

  /** What the list tells about a session. */
  function refresh(session: Session, agent = agents.objects.find(({ id }) => id === session.about.agent)): void {
    const { about, info, object } = session;
    const working = found.get(about.harness);
    if (agent && about.agentName !== agent.descriptor.name) {
      about.agentName = agent.descriptor.name;
      save(session);
    }
    const isNode = working?.harness.descriptor.internal ?? false;
    Object.assign(info, {
      title: object.descriptor.name,
      agent: about.agent,
      agentName: about.agentName,
      ...(models.get(about.agent) ?? { provider: "", model: "" }),
      harness: about.harness,
      harnessType: working ? nameOf(working.harness.type) : info.harnessType,
      node: about.startedBy.node,
      status: working?.status ?? "",
      lastUsed: about.lastUsed,
      keep: about.keep || isNode,
      keepDays: about.keepDays ?? -1,
    });
    show();
  }

  // --- The files ---

  const unsaved = new Set<Session>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const saveNow = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    for (const { files, about, id } of unsaved) {
      try {
        files.saveAbout(about);
      } catch (error) {
        hub.onWarning(`${id} could not be saved: ${(error as Error).message}`);
      }
    }
    unsaved.clear();
  };
  function save(session: Session): void {
    unsaved.add(session);
    saveTimer ??= setTimeout(saveNow, TOGETHER_MS);
  }

  const newAbout = (about: Partial<SessionAbout>): SessionAbout => ({
    title: "",
    agent: "",
    agentName: "",
    startedBy: { client: "", user: "", node: "" },
    created: hub.now(),
    lastUsed: hub.now(),
    keep: false,
    keepDays: null,
    thinking: "",
    readAloud: "agent",
    usage: { input: 0, output: 0 },
    harness: "",
    ...about,
  });

  async function share(key: string, about: SessionAbout): Promise<Session> {
    const files = new SessionFiles(join(folder, key));
    const { agent, keep, keepDays, thinking, readAloud, startedBy, harness, lastUsed, usage } = about;
    const object = await hub.share("Session@1", {
      key: `session-${key}`,
      name: about.title || "Session",
      created: true, // Others may remove it.
      ins: { keep, thinking, readAloud, ...(agent && { agent }), ...(keepDays !== null && { keepDays }) },
      outs: { startedBy, harness, file: files.file, lastUsed, usage },
      history: (port, { from, to, last }) =>
        port === "events.entry"
          ? files.read({ from, to, last: last ?? (from === undefined ? LATEST : undefined), isShown: true }).flatMap((entry) => {
              const shown = forEverybody(entry);
              return shown ? [{ time: entry.time, value: { entry: shown as never } }] : [];
            })
          : undefined,
      onRemove: () => forget(object.id),
    });
    const { id } = object;
    const info = { harnessType: "" } as SessionInfo;
    const session: Session = { id, files, about, object, info };
    const change = (part: Partial<SessionAbout>) => {
      Object.assign(about, part);
      save(session);
      refresh(session);
    };
    object.ins.agent.onChange((agent) => change({ agent: agent ?? "", agentName: "" }));
    object.ins.keep.onChange((keep) => change({ keep: keep ?? false }));
    object.ins.keepDays.onChange((keepDays) => change({ keepDays: keepDays ?? null }));
    object.ins.thinking.onChange((thinking) => change({ thinking: thinking ?? "" }));
    object.ins.readAloud.onChange((readAloud) => change({ readAloud: readAloud ?? "agent" }));
    sessions.set(id, session);
    refresh(session);
    return session;
  }

  async function add(about: Partial<SessionAbout>): Promise<Session> {
    const session = await share(crypto.randomUUID().slice(0, 13), newAbout(about));
    session.files.saveAbout(session.about);
    events.started.emit({ session: session.id });
    return session;
  }

  /** The object has been removed. */
  function forget(id: string): void {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    unsaved.delete(session);
    try {
      session.files.remove();
    } catch (error) {
      hub.onWarning(`The files of ${id} could not be removed: ${(error as Error).message}`);
    }
    void drop(session.about.harness);
    show();
  }

  function rename(session: Session, name: string): void {
    session.about.title = name;
    save(session);
    session.object.rename({ name: name || "Session" }).catch((error: Error) => hub.onWarning(error.message));
    refresh(session);
  }

  // --- Harnesses ---

  const types = new Map<string, HarnessType>();
  const describing = new Map<string, Promise<void>>();
  const stopTypes = hub.offers.watch(
    ({ id, type }) => {
      const known = hub
        .describe(type)
        .then(({ lineage, tags }) => {
          if (lineage.includes("Harness@1")) types.set(id, { id: type, name: nameOf(type), usesTools: tags.includes("tools") });
        })
        .catch(() => {}) // It has gone again.
        .finally(() => describing.delete(id));
      describing.set(id, known);
    },
    ({ id }) => void types.delete(id),
  );

  /** Tells others about each new request. What an earlier connection told is not new. */
  const watchRequests = ({ outs }: Asking, sessionOf: () => string | undefined) => {
    let asked = new Set<string>();
    return outs.requests.subscribe((requests, { stale }) => {
      const session = sessionOf();
      for (const [id, { title }] of Object.entries(requests ?? {})) {
        if (!asked.has(id) && !stale && session) events.needsPerson.emit({ session, title });
      }
      asked = new Set(Object.keys(requests ?? {}));
    });
  };
  const sessionWith = (harness: string) => [...sessions.values()].find(({ about }) => about.harness === harness);

  const harnesses = hub.discover("Harness@1", { internal: true });
  harnesses
    .on("added", (harness) => {
      const known: Found = { harness, status: "", isQueueEmpty: true, idleSince: hub.now(), stops: [] };
      const change = (part: Partial<Found>) => {
        Object.assign(known, part, { idleSince: hub.now() });
        const session = sessionWith(harness.id);
        if (session) refresh(session);
      };
      found.set(harness.id, known);
      known.stops.push(
        harness.outs.status.subscribe((status, { stale }) => change({ status: stale ? "" : (status ?? "") })),
        harness.outs.queued.subscribe((queued) => change({ isQueueEmpty: !queued?.length })),
        // The agent of a node is that of its session, also for the list and the rules.
        harness.ins.agent.subscribe((agent) => {
          const session = sessionWith(harness.id);
          if (agent && session && session.about.agent !== agent) void session.object.ins.agent.set(agent).catch(() => {});
        }),
        harness.events.answered.subscribe(({ text }) => {
          const session = sessionWith(harness.id);
          if (session) events.finished.emit({ session: session.id, text });
        }),
        watchRequests(harness, () => sessionWith(harness.id)?.id),
      );
      change({});
    })
    .on("removed", ({ id }) => {
      for (const stop of found.get(id)?.stops ?? []) stop();
      found.delete(id);
      const session = sessionWith(id);
      if (session) setHarness(session, "");
    });

  // Programs outside MiXion have no session here, but ask people too.
  const mcpClients = new Map<string, () => void>();
  const outside = hub
    .discover("McpClient@1", { internal: true })
    .on("added", (client) => mcpClients.set(client.id, watchRequests(client, () => client.id)))
    .on("removed", ({ id }) => {
      mcpClients.get(id)?.();
      mcpClients.delete(id);
    });

  /** Those who wait for a harness to begin with a session, by its id. */
  const waiting = new Map<string, () => void>();
  function setHarness(session: Session, harness: string): void {
    session.about.harness = harness;
    session.object.outs.harness.set(harness);
    save(session);
    refresh(session);
    if (harness) waiting.get(session.id)?.();
  }
  /** Removes a harness that nobody needs, unless it is a node in a flow. */
  async function drop(id: string): Promise<void> {
    if (!id || found.get(id)?.harness.descriptor.internal) return;
    await hub.removeObject(id).catch((error) => {
      if (!(error instanceof MixionError && error.code === "not_found")) hub.onWarning(`${id} could not be removed: ${error.message}`);
    });
  }

  /** The harness type that an agent wants, if somebody offers it now. */
  async function typeFor(agent: Agent): Promise<HarnessType> {
    await Promise.all(describing.values());
    const [wanted, accessRules, skills, flows] = await Promise.all([
      agent.ins.harnessType.get(),
      agent.ins.accessRules.get(),
      agent.ins.skills.get(),
      agent.ins.flows.get(),
    ]);
    const all = [...types.values()];
    if (wanted) {
      const type = all.find(({ name }) => name === wanted);
      if (!type) throw new MixionError("offline", `${agent.descriptor.name} uses the harness type ${wanted}, whose plugin is not running`);
      return type;
    }
    const needsTools = Object.keys(accessRules ?? {}).length > 0 || (skills ?? []).length > 0 || (flows ?? "off") !== "off";
    const type = all.find(({ usesTools }) => usesTools === needsTools) ?? all[0];
    if (!type) throw new MixionError("offline", "No plugin with a harness type is running, such as Basic or Pi");
    return type;
  }

  async function findAgent(id: string): Promise<Agent> {
    await agents.ready;
    const agent = agents.objects.find((object) => object.id === id);
    if (!agent) throw new MixionError("not_found", id ? `There is no agent ${id}. Choose another one` : "The session has no agent. Choose one");
    return agent;
  }

  async function openNow(session: Session): Promise<Harness> {
    await harnesses.ready;
    const now = found.get(session.about.harness);
    if (now) {
      const { harness, status, isQueueEmpty } = now;
      const { online, internal, name } = harness.descriptor;
      const isBusy = online && (!["idle", "error"].includes(status) || !isQueueEmpty);
      // The node in a flow decides the harness type.
      const wanted = internal || isBusy ? null : await findAgent(session.about.agent).then(typeFor).catch((error) => {
        if (online) return null; // It tells what is wrong with its agent.
        throw error;
      });
      if (!wanted || wanted.id === harness.type) {
        if (online) return harness;
        throw new MixionError("offline", `The harness ${name} of this session is not running`);
      }
      setHarness(session, "");
      void drop(harness.id);
    } else if (session.about.harness) setHarness(session, ""); // It is gone.

    const type = await typeFor(await findAgent(session.about.agent));
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const timer = setTimeout(() => reject(new MixionError("timeout", `${type.name} did not begin with the session in time`)), CLAIM_MS);
    waiting.set(session.id, resolve);
    let created = "";
    try {
      const harness = await hub.create(type.id, { name: type.name, ins: { session: session.id } });
      created = harness.id;
      await promise;
      return (await findHarness(created)).harness;
    } catch (error) {
      void drop(created);
      throw error;
    } finally {
      clearTimeout(timer);
      waiting.delete(session.id);
    }
  }

  /** A new object is found a moment after it has been shared. */
  async function findHarness(id: string): Promise<Found> {
    for (const end = Date.now() + FOUND_MS; Date.now() < end; await Bun.sleep(5)) {
      const known = found.get(id);
      if (known) return known;
    }
    throw new MixionError("not_found", `There is no harness ${id}`);
  }

  /** One at a time for each session, so that two browsers get the same harness. */
  const opening = new Map<string, Promise<Harness>>();
  const open: Manager["open"] = (id) => {
    const now = opening.get(id);
    if (now) return now;
    const opened = (async () => openNow(get(id)))().finally(() => opening.delete(id));
    opening.set(id, opened);
    return opened;
  };

  const create: Manager["create"] = async ({ agent: id, startedBy, maySystem, thinking = "", readAloud = "agent" }) => {
    const agent = await findAgent(id);
    // The harness only sees that we ask, and not for whom.
    if (!maySystem && (await agent.outs.isTrusted.get()) && (await agent.ins.ownTools.get()) !== "off") {
      throw new MixionError("denied", `Only those with the permission \`system\` may use ${agent.descriptor.name}`);
    }
    await typeFor(agent); // Nobody wants a session without a harness.
    const { descriptor } = agent;
    const session = await add({ agent: id, agentName: descriptor.name, startedBy: { user: "", ...startedBy }, thinking, readAloud });
    try {
      return { session: session.id, harness: await open(session.id) };
    } catch (error) {
      await session.object.remove();
      throw error;
    }
  };

  // --- What a harness does ---

  /** Nobody else can say that it is the harness, since the hub tells who calls. */
  const requireOwner = (harness: string, by: Identity) => {
    if (harness.slice(0, harness.indexOf("/")) !== by.client) throw new MixionError("denied", "Only the client that owns a harness can do this");
  };
  const requireSession = (harness: string, by: Identity): Session => {
    requireOwner(harness, by);
    const session = sessionWith(harness);
    if (!session) throw new MixionError("not_found", `${harness} has no session. It has been removed, or another harness works with it`);
    return session;
  };

  calls.claim.handle(async ({ harness: id, session: wanted = "", agent = "" }, { by }) => {
    requireOwner(id, by);
    const { harness } = await findHarness(id);
    const { internal } = harness.descriptor;
    const before = sessionWith(id);
    let session = wanted ? get(wanted) : before;
    if (session && session.about.harness && session.about.harness !== id) {
      await harnesses.ready;
      if (found.has(session.about.harness)) throw new MixionError("denied", `Another harness works with this session: ${session.about.harness}`);
    }
    session ??= await add({ agent, startedBy: { client: "", user: "", node: internal ? id : "" } });
    if (before && before !== session) setHarness(before, "");
    if (internal && agent && session.about.agent !== agent) await session.object.ins.agent.set(agent);
    setHarness(session, id);
    return { session: session.id, folder: session.files.folder };
  });

  /** Entries that come in several parts, by the id of the harness. */
  const parts = new Map<string, string>();
  calls.append.handle(({ harness, session: id, part, at = 0, isLast = true }, { by }) => {
    const session = requireSession(harness, by);
    if (session.id !== id) throw new MixionError("denied", `${harness} works with another session now`);
    const before = at === 0 ? "" : (parts.get(harness) ?? "");
    // This program was restarted in between, so all parts must be sent again.
    if (before.length !== at) throw new MixionError("offline", "The first parts of the entries have been lost");
    const text = before + part;
    if (!isLast) return void parts.set(harness, text);
    parts.delete(harness);
    append(session, readEntries(text));
  });

  function append(session: Session, entries: NewEntry[]): void {
    const { files, about, object } = session;
    const added = files.append(entries, hub.now());
    if (added.length === 0) return;
    for (const entry of added) {
      const { message, usage } = entry;
      if (message && !about.title) rename(session, titleOf(message.text || "A picture"));
      if (usage) {
        about.usage = { input: about.usage.input + usage.input, output: about.usage.output + usage.output };
        object.outs.usage.set(about.usage);
      }
      const shown = forEverybody(entry);
      if (shown) object.events.entry.emit({ entry: shown as never });
    }
    about.lastUsed = hub.now();
    object.outs.lastUsed.set(about.lastUsed);
    save(session);
    refresh(session);
  }

  calls.savePictures.handle(({ harness, pictures = [] }, { by }) => ({ names: requireSession(harness, by).files.pictures.save(pictures) }));

  // --- What people do ---

  calls.picture.handle(({ session, name }) => {
    const picture = get(session).files.pictures.read(name);
    if (!picture) throw new MixionError("not_found", "This picture is not there any more");
    return picture;
  });
  calls.whole.handle(({ session, entry: id, at = 0 }) => {
    const entry = get(session).files.get(id);
    if (!entry || entry.data) throw new MixionError("not_found", `There is no entry ${id}`);
    const text = JSON.stringify(entry);
    return { part: text.slice(at, at + WHOLE_PART), isLast: at + WHOLE_PART >= text.length };
  });
  calls.open.handle(async ({ session }) => ({ harness: (await open(session)).id }));
  calls.rename.handle(({ session, name }) => rename(get(session), name.trim()));

  calls.start.handle(async ({ agent, text, pictures = [], thinking = "", readAloud = "agent" }, { by, may, source, asker }) => {
    if (!text.trim() && pictures.length === 0) throw new MixionError("invalid_value", "The message is empty");
    const startedBy = { client: by.client, ...(by.user && { user: by.user }), node: source?.split("#")[0] ?? "" };
    const { session, harness } = await create({ agent, startedBy, maySystem: may.includes("system"), thinking, readAloud });
    try {
      await (asker ? harness.as(asker) : harness).calls.send({ text, ...(pictures.length > 0 && { pictures: [...pictures] }) });
    } catch (error) {
      await remove(session); // Nobody asked for an empty session.
      throw error;
    }
    return { session, harness: harness.id };
  });

  const remove = async (id: string) => {
    await sessions.get(id)?.object.remove();
    forget(id);
  };
  const removeAll = async (ids: string[]): Promise<{ count: number }> => {
    let count = 0;
    for (const id of ids) {
      try {
        await remove(id);
        count++;
      } catch (error) {
        hub.onWarning(`${id} could not be removed: ${(error as Error).message}`);
      }
    }
    return { count };
  };
  calls.remove.handle(({ select, unusedDays = 0, isTrial = false }) => {
    const ids = findFitting(list(), { select, unusedDays, now: hub.now() });
    return isTrial ? { count: ids.length } : removeAll(ids);
  });
  const cleanUp = async () => {
    // Without the harnesses, nobody knows which sessions are being used.
    await harnesses.ready;
    return removeAll(findOld(list(), { keepDays: ins.keepDays.value ?? 30, rules: ins.rules.value ?? {}, now: hub.now() }));
  };
  calls.cleanUp.handle(cleanUp);

  /** Those that nobody has used for a while. The next message creates another one. */
  const dropIdle = () => {
    for (const { harness, status, isQueueEmpty, idleSince } of [...found.values()]) {
      const session = sessionWith(harness.id);
      const isIdle = harness.descriptor.online && ["idle", "error"].includes(status) && isQueueEmpty;
      if (!session || harness.descriptor.internal || !isIdle || hub.now() - idleSince < idleMs) continue;
      void drop(harness.id);
    }
  };

  // --- The earlier sessions ---

  const keys = readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [entry.name] : []));
  for (let at = 0; at < keys.length; at += 50) {
    await Promise.all(
      keys.slice(at, at + 50).map(async (key) => {
        const about = new SessionFiles(join(folder, key)).readAbout();
        if (about) await share(key, newAbout(about));
        else hub.onWarning(`${join(folder, key)} is not a session that can be read, so it is left as it is`);
      }),
    );
  }
  void harnesses.ready.then(() => {
    for (const session of sessions.values()) if (session.about.harness && !found.has(session.about.harness)) setHarness(session, "");
  });

  const cleanUpTimer = setInterval(() => void cleanUp(), cleanUpMs);
  const idleTimer = setInterval(dropIdle, Math.min(idleMs, 60_000));
  return {
    create,
    open,
    entries: (id) => get(id).files.read(),
    remove,
    stop() {
      clearInterval(cleanUpTimer);
      clearInterval(idleTimer);
      clearTimeout(showTimer);
      saveNow();
      stopTypes();
      for (const discovery of [agents, harnesses, outside]) discovery.stop();
    },
  };
}

function readEntries(text: string): NewEntry[] {
  let entries: unknown;
  try {
    entries = JSON.parse(text);
  } catch {
    throw new MixionError("invalid_value", "The entries are not JSON");
  }
  const isEntry = (entry: unknown) => typeof entry === "object" && entry !== null && !Array.isArray(entry);
  if (!Array.isArray(entries) || !entries.every(isEntry)) throw new MixionError("invalid_value", "The entries must be a list of JSON objects");
  return entries;
}

function titleOf(message: string): string {
  const line = message.trim().split("\n")[0]!.trim();
  return line.length > LONGEST_TITLE ? `${line.slice(0, LONGEST_TITLE).replace(/\s+\S*$/, "")}…` : line;
}
