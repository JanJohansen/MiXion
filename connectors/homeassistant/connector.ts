// Shares the entities of Home Assistant in MiXion, for as long as it can be reached (DESIGN 14.5).

import { type Hub, MixionError } from "@mixion/sdk";
import { takePicture } from "./camera";
import { Connection, Refused } from "./connection";
import { Entity, type PastState } from "./entity";
import { type Choices, type Command, isAvailable, type Kind, kindOf, POSITION } from "./kinds";
import { applyEvent, type EntityState, matterSwitches, pairSwitches, type Place, readPlaces } from "./states";
import { CONNECTION, TYPES } from "./types";

export interface ConnectorOptions {
  url: string;
  token: string;
  include?: Choices;
  log?: (text: string) => void;
  /** Times that tests make shorter. */
  retryMs?: number;
  confirmMs?: number;
  timeoutMs?: number;
  pingMs?: number;
  goneMs?: number;
}

const LONGEST_WAIT = 60_000;
/** Entities are away for a while when Home Assistant starts, or when something in it is reloaded. */
const GONE_MS = 10 * 60_000;
const REGISTRIES = ["entity_registry_updated", "device_registry_updated", "area_registry_updated"];

export async function startConnector(hub: Hub, options: ConnectorOptions): Promise<{ stop(): void }> {
  const { include = {}, log = console.log, retryMs = 1000, confirmMs, goneMs = GONE_MS } = options;
  for (const type of TYPES) await hub.defineType(type);
  const { outs: self } = await hub.share(await hub.defineType(CONNECTION), {
    key: "connection",
    name: "Connection to Home Assistant",
    outs: { status: "connecting" },
  });

  const entities = new Map<string, Entity>();
  /** Being shared or removed. They are looked at again afterwards. */
  const busy = new Set<string>();
  /** When they were last seen. They are removed if they do not come back. */
  const gone = new Map<string, number>();
  let states = new Map<string, EntityState>();
  let places = new Map<string, Place>();
  /** By the entity with the position of a button, the one with its presses. */
  let buttons = new Map<string, string>();
  let unit = "°C";
  let connection: Connection | null = null;
  let isStopped = false;

  // --- Objects ---

  async function send({ domain, service, data = {} }: Command, id: string): Promise<void> {
    if (!connection) throw new Error("There is no connection to Home Assistant");
    await connection.request("call_service", { domain, service, service_data: data, target: { entity_id: id } });
  }

  /** Of these, only the state changes, and what else there is about them is much to read. */
  const PLAIN = ["sensor", "binary_sensor", "switch", "input_boolean"];

  async function past(id: string, from: number, to: number): Promise<PastState[]> {
    if (!connection) throw new MixionError("offline", "There is no connection to Home Assistant");
    const isPlain = PLAIN.includes(id.split(".")[0]!);
    const answer = await connection.request<Record<string, { s: string; a?: Record<string, unknown>; lu: number }[]>>(
      "history/history_during_period",
      {
        ...{ start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString(), entity_ids: [id] },
        ...{ significant_changes_only: isPlain, no_attributes: isPlain, minimal_response: false },
      },
    );
    const { attributes = {} } = states.get(id) ?? {};
    return (answer?.[id] ?? []).map(({ s: state, a, lu }) => ({
      ...{ state, attributes: isPlain || !a ? attributes : a },
      // The first one is told with the start of the period. In seconds, with more decimals than ours.
      time: Math.max(from, Math.floor(lu * 1000)),
    }));
  }

  function labelsOf(id: string, { label }: Kind): Record<string, string> {
    const { room, device } = places.get(id) ?? {};
    return { ...(room && { room }), ...(device && { device }), ...(label && { kind: label }) };
  }

  /** With what another entity tells about the same button. */
  function stateOf(id: string): EntityState | undefined {
    const state = states.get(id);
    const other = [...buttons].find(([, button]) => button === id)?.[0];
    if (!state || !other) return state;
    return { ...state, attributes: { ...state.attributes, [POSITION]: states.get(other)?.state } };
  }

  /** Makes the object of an entity fit to what Home Assistant says about it now. */
  function show(id: string): void {
    if (busy.has(id) || !connection || isStopped) return;
    const entity = entities.get(id);
    const state = stateOf(id);
    if (!state) {
      if (!entity || gone.has(id)) return;
      gone.set(id, Date.now());
      return entity.update(null);
    }
    gone.delete(id);
    const isLeftOut = places.get(id)?.isLeftOut ?? false;
    const kind = isLeftOut ? undefined : kindOf(id, state, include, unit);
    if (entity) {
      // A device that cannot be reached may not tell what it is.
      const isOther = kind ? kind.type !== entity.type : isLeftOut;
      if (isOther && (isLeftOut || isAvailable(state))) return remove(id, entity);
      const isKnown = kind?.type === entity.type;
      return entity.update(state, isKnown ? kind : undefined, isKnown ? labelsOf(id, kind!) : undefined);
    }
    if (!kind) return;
    doAlone(id, async () => {
      const send_ = (command: Command) => send(command, id);
      const take = (signal: AbortSignal) => takePicture(options, id, signal);
      const about = { hub, id, kind, labels: labelsOf(id, kind), log, ...(confirmMs && { confirmMs }) };
      const shared = { ...about, send: send_, take, past: (from: number, to: number) => past(id, from, to) };
      entities.set(id, await Entity.share(shared, state));
    });
  }

  function remove(id: string, entity: Entity): void {
    entities.delete(id);
    gone.delete(id);
    doAlone(id, () => entity.remove());
  }

  function doAlone(id: string, action: () => Promise<void>): void {
    busy.add(id);
    action()
      .catch((error) => log(`${id} cannot be shared: ${error.message}`))
      .then(() => {
        busy.delete(id);
        self.entities.set(entities.size);
        // It may have changed in the meantime, or the connection may be gone.
        if (!connection) entities.get(id)?.update(null);
        else if (entities.has(id) || states.get(id) !== undefined) showLater(id);
      });
  }

  /** Not at once, since something that fails would otherwise be tried again forever. */
  const failed = new Map<string, EntityState>();
  function showLater(id: string): void {
    const state = states.get(id);
    if (!entities.has(id)) {
      if (!state || failed.get(id) === state) return;
      failed.set(id, state);
    } else failed.delete(id);
    show(id);
  }

  /** Tells what is missing, for somebody who looks for it. */
  function countLeftOut(): void {
    const counts: Record<string, number> = {};
    for (const [id, state] of states) {
      const isHidden = places.get(id)?.isLeftOut;
      if (!isHidden && (entities.has(id) || kindOf(id, state, include, unit))) continue;
      const what = isHidden ? "hidden or for setup" : id.split(".")[0]!;
      counts[what] = (counts[what] ?? 0) + 1;
    }
    self.leftOut.set(counts);
  }

  const goneTimer = setInterval(() => {
    for (const [id, since] of gone) {
      const entity = entities.get(id);
      if (entity && !busy.has(id) && Date.now() - since >= goneMs) remove(id, entity);
    }
  }, Math.min(60_000, goneMs));

  // --- The connection ---

  async function readRegistries(from: Connection): Promise<void> {
    const [entityList, devices, areas] = await Promise.all([
      from.request<any>("config/entity_registry/list_for_display"),
      from.request<any>("config/device_registry/list"),
      from.request<any>("config/area_registry/list"),
    ]);
    places = readPlaces({ entities: entityList, devices, areas });
    const entity_ids = matterSwitches(entityList);
    buttons =
      entity_ids.length > 0
        ? pairSwitches(await from.request("config/entity_registry/get_entries", { entity_ids }))
        : new Map();
  }

  async function use(opened: Connection): Promise<void> {
    const config = await opened.request<any>("get_config");
    unit = config?.unit_system?.temperature ?? "°C";
    await readRegistries(opened);
    let timer: ReturnType<typeof setTimeout>;
    const readAgain = () => {
      clearTimeout(timer);
      // Many things often change together, such as when a device is added.
      timer = setTimeout(async () => {
        try {
          await readRegistries(opened);
          for (const id of states.keys()) show(id);
          countLeftOut();
        } catch (error) {
          if (connection === opened) log(`The rooms in Home Assistant cannot be read: ${(error as Error).message}`);
        }
      }, 500);
    };
    for (const event_type of REGISTRIES) await opened.subscribe("subscribe_events", { event_type }, readAgain);

    states = new Map();
    connection = opened;
    let isFirst = true;
    await opened.subscribe("subscribe_entities", {}, (event) => {
      const changed = applyEvent(states, event);
      for (const id of new Set(changed.flatMap((id) => [id, buttons.get(id) ?? id]))) show(id);
      // Those that were removed while there was no connection.
      if (isFirst) for (const id of entities.keys()) if (!states.has(id)) show(id);
      if (isFirst) countLeftOut();
      isFirst = false;
    });
  }

  async function keepConnected(): Promise<void> {
    let failures = 0;
    let lastProblem = "";
    const tell = (problem: string) => {
      self.problem.set(problem);
      if (problem && problem !== lastProblem) log(problem);
      lastProblem = problem;
    };
    while (!isStopped) {
      let opened: Connection | null = null;
      try {
        opened = await Connection.open(options);
        if (isStopped) return opened.close();
        await use(opened);
        failures = 0;
        log(`Connected to Home Assistant ${opened.version}`);
        self.version.set(opened.version);
        self.status.set("connected");
        tell("");
        tell(await opened.closed);
      } catch (error) {
        opened?.close();
        tell((error as Error).message);
        if (error instanceof Refused) {
          self.status.set("refused");
          return log("It is not tried again until the settings have been changed, or the plugin is restarted");
        }
      }
      connection = null;
      if (isStopped) return;
      self.status.set("connecting");
      gone.clear();
      for (const entity of entities.values()) entity.update(null);
      await new Promise((resolve) => setTimeout(resolve, Math.min(LONGEST_WAIT, retryMs * 2 ** failures++)));
    }
  }
  void keepConnected();

  return {
    stop() {
      isStopped = true;
      clearInterval(goneTimer);
      connection?.close();
    },
  };
}
