// Makes the running flows happen. It compares what they need with what there is, and makes,
// changes or removes only what differs. The same comparison handles a deploy, a device that comes
// back and a hub that has restarted, and it leaves the timers in unchanged nodes alone.

import { isStream, type Json, type LinkInfo, type ResolvedType } from "@mixion/core";
import type { Hub, Mandate } from "@mixion/sdk";
import { findPort, type FlowContent, followingIns, splitEnd } from "../shared/flow";
import type { World } from "./world";

/** Waits a moment, since changes often come together. */
const DELAY_MS = 20;
/** While something is wrong, try again now and then, also if nothing has changed. */
const RETRY_MS = 10_000;
const RETRY_FAILURE_MS = 1000;
/** How long to wait for the first value of a slow device, before its value is used. */
const FIRST_VALUE_MS = 500;

type Problems = Record<string, string>;
type Flows = ReadonlyMap<string, FlowContent>;
/** The first problem of a node or link counts, since the others often follow from it. */
type Report = (flow: string, place: string, text: string) => void;

interface RunningFlow {
  content: FlowContent;
  /** From whoever deployed it. Null if that was before there were mandates: it then has our permissions. */
  mandate: Mandate | null;
  /** The nodes whose type has START_TAG have been told that the flow has started. */
  isStarted: boolean;
  /** By place: { "links.l1": "…" }. Null until everything has been tried once. */
  problems: Problems | null;
}

/** An object that was made for a node. */
interface Created {
  id: string;
  type: string;
  /** What each input was last set to, as JSON, or LINKED. */
  ins: Map<string, string>;
}
/** The level of a link from a call output. Without the link, a call would fail or look as if nobody answers it. */
const FIRST = -1;
const LINKED = "linked";
const UNKNOWN = "unknown";
/** Node types with this tag have a call `start`, which is made when everything is linked. */
const START_TAG = "start";

interface WantedLink {
  from: string;
  to: string;
  exclusive: boolean;
  /** 0 if the values come from a device, and more for each created node on the way. See FIRST. */
  level: number;
  /** Where it is in the flows. Two flows can want the same link. */
  places: { flow: string; place: string }[];
}

export class Engine {
  readonly #flows = new Map<string, RunningFlow>();
  /** What the flows that do not run consist of. Their saved nodes are kept. */
  readonly #stopped = new Map<string, FlowContent>();
  /** By flow and node: "evening.delay". */
  readonly #created = new Map<string, Created>();
  readonly #linkErrors = new Map<string, string>();
  /** Why nodes do not work, by object. */
  readonly #failures = new Map<string, string>();
  readonly #listeners = new Set<(flow: string) => void>();
  #waiting: (() => void)[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #isBusy = false;
  #isDirty = false;
  #isCleanedUp = false;
  #isClosed = false;

  constructor(
    readonly hub: Hub,
    readonly world: World,
  ) {
    world.onChange(() => this.#schedule());
  }

  /** Called when the problems of a flow are different. */
  onChange(listener: (flow: string) => void): void {
    this.#listeners.add(listener);
  }

  /** Null until everything in the flow has been tried once. */
  problemsOf(flow: string): Problems | null {
    return this.#flows.get(flow)?.problems ?? null;
  }

  /** Starts a flow, or replaces what it does. Resolves when everything has been tried once. */
  async run(flow: string, content: FlowContent, mandate: Mandate | null): Promise<void> {
    this.#stopped.delete(flow);
    this.#flows.set(flow, { content, mandate, problems: null, isStarted: this.#flows.get(flow)?.isStarted ?? false });
    await this.#applied();
  }

  /** Nodes that the hub saves, such as a session, are kept if the flow can run again. */
  async stop(flow: string, content: FlowContent | null): Promise<void> {
    this.#flows.delete(flow);
    if (content) this.#stopped.set(flow, content);
    else this.#stopped.delete(flow);
    await this.#applied();
  }

  /** Tells why a node does not work, or that it works again. */
  setFailure(object: string, text: string | null): void {
    if ((this.#failures.get(object) ?? null) === text) return;
    if (text === null) this.#failures.delete(object);
    else this.#failures.set(object, text);
    this.#schedule();
  }

  close(): void {
    this.#isClosed = true;
    clearTimeout(this.#timer);
    clearTimeout(this.#retryTimer);
  }

  #applied(): Promise<void> {
    const applied = new Promise<void>((resolve) => this.#waiting.push(resolve));
    this.#schedule(0);
    return applied;
  }

  #schedule(delay = DELAY_MS): void {
    this.#isDirty = true;
    if (this.#isBusy || this.#isClosed) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#work(), delay);
  }

  async #work(): Promise<void> {
    if (!this.world.isReady) return; // The world tells when it is.
    this.#isBusy = true;
    this.#isDirty = false;
    clearTimeout(this.#retryTimer);
    const waiting = this.#waiting.splice(0);
    let hasFailed = false;
    try {
      await this.#apply();
      for (const resolve of waiting) resolve();
    } catch (error) {
      // Normally because the connection was lost in the middle.
      if (this.hub.status === "online") this.hub.onWarning(`The flows: ${(error as Error).stack}`);
      this.#waiting.unshift(...waiting);
      hasFailed = true;
    }
    this.#isBusy = false;
    if (this.#isDirty || hasFailed) this.#schedule(hasFailed ? RETRY_FAILURE_MS : DELAY_MS);
    const isWrong = [...this.#flows.values()].some(({ problems }) => Object.keys(problems ?? {}).length > 0);
    if (isWrong && !this.#isClosed) this.#retryTimer = setTimeout(() => this.#schedule(), RETRY_MS);
  }

  async #apply(): Promise<void> {
    if (!this.#isCleanedUp) await this.#cleanUp();
    this.#isCleanedUp = true;

    // Flows can be started and stopped while this runs, and are then looked at again.
    const flows: Flows = new Map([...this.#flows].map(([flow, { content }]) => [flow, content]));
    const problems = new Map<string, Problems>([...flows.keys()].map((flow) => [flow, {}]));
    const report: Report = (flow, place, text) => {
      problems.get(flow)![place] ??= text;
    };

    await this.#removeObjects(flows);
    await this.#removeSaved(flows);
    await this.#createObjects(flows, report);
    const links = this.#wantedLinks(flows, report);
    await this.#removeLinks(links);
    await this.#setIns(flows, report);
    await this.#makeLinks(links);
    this.#tellStart(flows);

    for (const [key, { places, from, to }] of links) {
      const existing = this.#findLink(from, to);
      const { code, message } = existing?.problem ?? {};
      const isLost = code === "denied" && existing!.mandate;
      const text = existing
        ? message && `${message}${isLost ? ". It works again when somebody who may do it deploys the flow" : ""}`
        : this.#linkErrors.get(key);
      // The node tells already if its device is offline.
      const isOffline = [from, to].some((ref) => !this.world.objects.get(objectIn(ref))?.online);
      if (text && !isOffline) for (const { flow, place } of places) report(flow, place, text);
    }
    for (const [key, { id }] of this.#created) {
      const { node: flow, name: node } = splitEnd(key);
      const text = this.#failures.get(id);
      if (text && problems.has(flow)) report(flow, `nodes.${node}`, text);
    }
    for (const [flow, found] of problems) {
      const running = this.#flows.get(flow);
      if (!running || running.content !== flows.get(flow)) continue;
      const isSame = JSON.stringify(running.problems) === JSON.stringify(found);
      running.problems = found;
      if (!isSame) for (const listener of this.#listeners) listener(flow);
    }
  }

  /** What an earlier run of this program left behind. Its nodes have forgotten everything. */
  async #cleanUp(): Promise<void> {
    for (const { id } of this.#ownLinks()) await this.hub.unlink(id);
    for (const { id, parent, created, online, persist } of [...this.world.objects.values()]) {
      const isLeftOver = created && online && !persist && !this.#isOwn(id) && parent && this.#isOwn(parent);
      if (isLeftOver) await this.hub.removeObject(id).catch(() => {});
    }
  }

  // --- Objects ---

  async #removeObjects(flows: Flows): Promise<void> {
    for (const [key, { id, type }] of [...this.#created]) {
      const { node: flow, name: node } = splitEnd(key);
      const isWanted = flows.get(flow)?.nodes?.[node]?.create === type;
      const known = this.world.objects.get(id);
      if (known?.persist) {
        // It comes back when its plugin does, and #removeSaved decides when it is not needed.
        if (!isWanted) this.#created.delete(key);
        continue;
      }
      // Our own objects are only offline while there is no connection.
      const exists = known !== undefined && (known.online || this.#isOwn(id));
      if (isWanted && exists) continue;
      this.#created.delete(key);
      if (exists) await this.hub.removeObject(id).catch((error) => this.hub.onWarning(error.message));
    }
  }

  /** A saved object stays until its node or its flow has been removed, also after a restart. */
  async #removeSaved(flows: Flows): Promise<void> {
    for (const { id, type, parent, created, persist } of [...this.world.objects.values()]) {
      if (!created || !persist || !parent || !this.#isOwn(parent)) continue;
      const flow = parent.slice(this.hub.uid.length + 1);
      const content = flows.get(flow) ?? this.#stopped.get(flow);
      if (!content && this.world.objects.has(parent)) continue; // The flow is not known yet.
      const isWanted = Object.entries(content?.nodes ?? {}).some(
        ([node, { create }]) => create === type && id.endsWith(`/${flow}.${node}`),
      );
      if (!isWanted) await this.hub.removeObject(id).catch((error) => this.hub.onWarning(error.message));
    }
  }

  #findSaved(flow: string, node: string, type: string): string | undefined {
    const found = [...this.world.objects.values()].find(
      ({ id, type: its, parent, created, persist }) =>
        created && persist && its === type && parent === `${this.hub.uid}/${flow}` && id.endsWith(`/${flow}.${node}`),
    );
    return found?.id;
  }

  async #createObjects(flows: Flows, report: Report): Promise<void> {
    for (const [flow, content] of flows) {
      const linked = followingIns(content, this.world);
      for (const [id, { create, name, ins = {} }] of Object.entries(content.nodes ?? {})) {
        const key = `${flow}.${id}`;
        if (!create || this.#created.has(key)) continue;
        const given = Object.entries(ins).filter(([port]) => !linked.has(`${id}.${port}`));
        const saved = this.#findSaved(flow, id, create);
        if (saved) {
          // Its settings can have changed since it was saved.
          this.#created.set(key, { id: saved, type: create, ins: new Map(given.map(([port]) => [port, UNKNOWN])) });
          continue;
        }
        try {
          const object = await this.hub.create(create, {
            key,
            name: name || id,
            parent: `${this.hub.uid}/${flow}`,
            internal: true,
            ins: Object.fromEntries(given),
            as: this.#mandateOf(flow),
          });
          const set = new Map(given.map(([port, value]) => [port, JSON.stringify(value)]));
          this.#created.set(key, { id: object.id, type: create, ins: set });
        } catch (error) {
          if (this.hub.status !== "online") throw error;
          report(flow, `nodes.${id}`, `It could not be created: ${(error as Error).message}`);
        }
      }
    }
  }

  /** Settings that were changed by a deploy, and inputs that have lost their link. */
  async #setIns(flows: Flows, report: Report): Promise<void> {
    for (const [key, created] of this.#created) {
      const { node: flow, name: node } = splitEnd(key);
      const content = flows.get(flow);
      const type = this.world.type(created.type);
      if (!content || !type) continue;
      const linked = followingIns(content, this.world);
      const given = content.nodes?.[node]?.ins ?? {};
      for (const [port, about] of Object.entries(type.ins)) {
        if (isStream(about)) continue; // It has no value.
        const value = (given[port] ?? null) as Json;
        const wanted = linked.has(`${node}.${port}`) ? LINKED : JSON.stringify(value);
        if (wanted === (created.ins.get(port) ?? "null")) continue;
        // One that the hub has saved gets them when its plugin is back.
        if (wanted !== LINKED && this.world.objects.get(created.id)?.online === false) continue;
        try {
          if (wanted !== LINKED) await this.#nodeOf(flow, created.id).port(`ins.${port}`).set(value);
          created.ins.set(port, wanted);
        } catch (error) {
          if (this.hub.status !== "online") throw error;
          report(flow, `nodes.${node}`, (error as Error).message);
        }
      }
    }
  }

  #tellStart(flows: Flows): void {
    for (const [flow, running] of this.#flows) {
      if (running.isStarted || running.content !== flows.get(flow)) continue;
      running.isStarted = true;
      for (const [key, { id, type }] of this.#created) {
        if (splitEnd(key).node !== flow || !this.world.type(type)?.tags.includes(START_TAG)) continue;
        const start = this.#nodeOf(flow, id).port("calls.start") as unknown as () => Promise<unknown>;
        start().catch((error: Error) => this.hub.onWarning(`${id} was not started: ${error.message}`));
      }
    }
  }

  #mandateOf(flow: string): Mandate | undefined {
    return this.#flows.get(flow)?.mandate ?? undefined;
  }

  /** An object that was made for a flow, as whoever deployed it can use it. */
  #nodeOf(flow: string, id: string) {
    const object = this.hub.object(id);
    const mandate = this.#mandateOf(flow);
    return mandate ? object.as(mandate) : object;
  }

  #isOwn(object: string): boolean {
    return object.startsWith(`${this.hub.uid}/`);
  }

  // --- Links ---

  #ownLinks(): LinkInfo[] {
    return [...this.world.links.values()].filter(
      ({ createdBy, through }) => (through ?? createdBy).client === this.hub.uid,
    );
  }

  #findLink(from: string, to: string): LinkInfo | undefined {
    return this.#ownLinks().find((link) => link.from === from && link.to === to);
  }

  #wantedLinks(flows: Flows, report: Report): Map<string, WantedLink> {
    const wanted = new Map<string, WantedLink>();
    for (const [flow, content] of flows) {
      const { nodes = {}, links = {} } = content;
      const objects = new Map<string, { id: string; type: ResolvedType }>();
      for (const [node, { object }] of Object.entries(nodes)) {
        const id = object || this.#created.get(`${flow}.${node}`)?.id;
        const known = id ? this.world.objects.get(id) : undefined;
        const type = known && this.world.type(known.type);
        if (known && type) objects.set(node, { id: known.id, type });
        if (id && !known?.online && !this.#isOwn(id)) {
          report(flow, `nodes.${node}`, known ? "It is offline" : `There is no object ${id}`);
        }
      }
      const levelOf = levels(content);
      for (const [id, { from, to, exclusive = false }] of Object.entries(links)) {
        const refOf = (end: string, side: "from" | "to") => {
          const { node, name } = splitEnd(end);
          const object = objects.get(node);
          if (!object) return undefined; // The node has a problem already.
          const port = findPort(object.type, name, side);
          if (!port) report(flow, `links.${id}`, `${object.type.id} has no "${name}"`);
          return port && `${object.id}#${port}`;
        };
        const [source, target] = [refOf(from, "from"), refOf(to, "to")];
        if (!source || !target) continue;
        const key = `${source} ${target}`;
        const isToDevice = !nodes[splitEnd(to).node]?.create;
        const isCalling = source.includes("#callers.");
        const level = isCalling ? FIRST : isToDevice ? Infinity : levelOf(splitEnd(from).node);
        const link = wanted.get(key) ?? { from: source, to: target, exclusive, level, places: [] };
        link.places.push({ flow, place: `links.${id}` });
        wanted.set(key, link);
      }
    }
    return wanted;
  }

  async #removeLinks(wanted: ReadonlyMap<string, WantedLink>): Promise<void> {
    for (const { id, from, to, exclusive, mandate, problem } of this.#ownLinks()) {
      const link = wanted.get(`${from} ${to}`);
      const flows = this.#flowsOf(link);
      // It must have the permissions of one of the flows that want it.
      const isTheirs = flows.some((flow) => this.#mandateOf(flow)?.object === mandate);
      const mayAnotherWork = problem?.code === "denied" && flows.length > 1;
      if (link?.exclusive === exclusive && isTheirs && !mayAnotherWork) continue;
      await this.hub.unlink(id).catch((error) => this.hub.onWarning(error.message));
    }
  }

  #flowsOf(link: WantedLink | undefined): string[] {
    return [...new Set(link?.places.map(({ flow }) => flow))];
  }

  /** With the mandate of the first flow that may. */
  async #makeLink(link: WantedLink): Promise<void> {
    const { from, to, exclusive } = link;
    const problems: Error[] = [];
    for (const flow of this.#flowsOf(link)) {
      try {
        await this.hub.link(from, to, { exclusive, as: this.#mandateOf(flow) });
        return;
      } catch (error) {
        problems.push(error as Error);
      }
    }
    throw problems[0];
  }

  /**
   * Starts at the sensors, and ends at the devices that are controlled. Each created node has its
   * first values before something is linked to it. Otherwise, a lamp could flash when a flow
   * starts, because an And has heard from only one of its links.
   */
  async #makeLinks(wanted: ReadonlyMap<string, WantedLink>): Promise<void> {
    this.#linkErrors.clear();
    const missing = [...wanted.values()].filter(({ from, to }) => !this.#findLink(from, to));
    const steps = [...new Set(missing.map(({ level }) => level))].sort((a, b) => a - b);
    for (const step of steps) {
      const links = missing.filter(({ level }) => level === step);
      for (const link of links) {
        try {
          await this.#makeLink(link);
        } catch (error) {
          if (this.hub.status !== "online") throw error;
          this.#linkErrors.set(`${link.from} ${link.to}`, (error as Error).message);
        }
      }
      if (step !== steps.at(-1)) await Promise.all(links.map(({ from }) => this.#firstValue(from)));
    }
  }

  /** The hub gives the value to the link first, and then to us. */
  async #firstValue(ref: string): Promise<void> {
    const [object = "", port = ""] = ref.split("#");
    if (!port.startsWith("outs.")) return;
    const about = this.world.type(this.world.typeOfObject(object) ?? "")?.outs[port.slice("outs.".length)];
    if (about && isStream(about)) return; // It has no value.
    let stop = (): void => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((resolve) => {
      timer = setTimeout(resolve, FIRST_VALUE_MS);
      stop = this.hub
        .object(object)
        .port(port as `outs.${string}`)
        .subscribe(() => resolve());
    });
    clearTimeout(timer);
    stop();
  }
}

const objectIn = (ref: string) => ref.slice(0, ref.lastIndexOf("#"));

/** 0 for a device, and for a created node one more than the furthest node that is linked to it. */
function levels({ nodes = {}, links = {} }: FlowContent): (node: string) => number {
  const known = new Map<string, number>();
  const levelOf = (node: string): number => {
    const level = known.get(node);
    if (level !== undefined) return level;
    known.set(node, 0); // Ends a loop.
    const sources = Object.values(links)
      .filter(({ to }) => splitEnd(to).node === node)
      .map(({ from }) => levelOf(splitEnd(from).node));
    const result = nodes[node]?.create ? 1 + Math.max(0, ...sources) : 0;
    known.set(node, result);
    return result;
  };
  return levelOf;
}
