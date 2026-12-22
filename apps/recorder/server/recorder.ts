// Records what the rules select, and answers for it (DESIGN 6.5).

import { isEqual, isStream, own, PORT_KINDS, type PortType } from "@mixion/core";
import type { Hub, RemoteObject, ResolvedType } from "@mixion/sdk";
import { readRules, RECORDER_TYPE, rulesFor, selects } from "@mixion/ui/recording";
import { HistoryStore, type RecordedPort } from "./store";
import { Track, type TrackOptions } from "./track";

const CLEAN_UP_MS = 60 * 60 * 1000;
const SIZE_MS = 10_000;
/** Many objects often come or go together. */
const REFRESH_MS = 50;

export interface RecorderOptions {
  /** Without it, nothing is kept after this program ends. */
  file?: string;
}

export async function startRecorder(hub: Hub, { file }: RecorderOptions = {}) {
  await hub.ready; // From now on, it knows the time of the hub.
  const recorder = await hub.share(RECORDER_TYPE, { key: "main", name: "Recorder", persist: true });
  const store = new HistoryStore(file, () => hub.now());
  const provide = hub.provideHistory((object, port, query) => store.read(object, port, query));
  const objects = new Map<string, RemoteObject>();
  const types = new Map<string, ResolvedType>();
  /** By "object#port". */
  const tracks = new Map<string, Track>();
  /** What the hub has been told about each object. */
  const provided = new Map<string, string[]>();
  let isClosed = false;

  const rulesNow = () => readRules(recorder.ins.rules.value);

  // --- Who made each rule ---

  const creators = new Map(
    Object.entries(recorder.outs.rules.value ?? {}).map(([name, { createdBy }]) => [name, createdBy]),
  );
  let before = creators.size > 0 ? rulesNow() : {};
  recorder.ins.rules.onChange((_, { by }) => {
    const after = rulesNow();
    for (const name of Object.keys(after)) {
      if (!creators.has(name) || !isEqual(before[name], after[name])) {
        creators.set(name, { client: by.client, user: by.user ?? "" });
      }
    }
    for (const name of creators.keys()) if (!after[name]) creators.delete(name);
    before = after;
    refresh();
  });

  // --- From rules to ports ---

  const portOf = ({ type }: RemoteObject, port: string) => {
    const at = port.indexOf(".");
    const kind = PORT_KINDS.find((kind) => kind === port.slice(0, at));
    const definition = types.get(type);
    return kind && definition && own(definition[kind] as Record<string, object>, port.slice(at + 1));
  };
  const problemWith = (object: RemoteObject, port: string): string => {
    if (port.startsWith("calls.")) return "Calls cannot be recorded";
    const found = portOf(object, port);
    if (!found) return `${object.id} has no ${port}`;
    if (!("type" in found) || found.type === "records" || !isStream(found as PortType)) return "";
    return `${port} is a stream of ${found.type}, which cannot be recorded`;
  };
  const isRecords = (object: RemoteObject | undefined, port: string) => {
    const found = object && portOf(object, port);
    return found !== undefined && "type" in found && found.type === "records";
  };

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    refreshTimer ??= setTimeout(() => {
      refreshTimer = undefined;
      if (!isClosed) refreshNow();
    }, REFRESH_MS);
  };

  const refreshNow = () => {
    const rules = rulesNow();
    const wanted = new Map<string, { object: RemoteObject; port: string; options: TrackOptions }>();
    const status: NonNullable<typeof recorder.outs.rules.value> = {};
    for (const [name, rule] of Object.entries(rules)) {
      const { select } = rule;
      const found = [...objects.values()].filter(({ descriptor }) => selects(rule, descriptor));
      const problems = found.map((object) => problemWith(object, select.port));
      let problem = problems.every(Boolean) ? (problems[0] ?? "") : "";
      if (!select.object && !select.type) problem = "The rule must have an object or a type";
      else if (select.object && found.length === 0) problem = `${select.object} is not there`;
      let ports = 0;
      found.forEach((object, index) => {
        if (problems[index]) return;
        ports++;
        const ref = `${object.id}#${select.port}`;
        if (!wanted.has(ref)) {
          wanted.set(ref, { object, port: select.port, options: rulesFor(rules, object.descriptor, select.port)! });
        }
      });
      status[name] = { ports, error: problem, createdBy: creators.get(name) ?? { client: hub.uid, user: "" } };
    }

    for (const [ref, track] of tracks) {
      if (wanted.has(ref)) continue;
      track.stop();
      tracks.delete(ref);
    }
    for (const [ref, { object, port, options }] of wanted) {
      const track = tracks.get(ref);
      if (track) track.change(options);
      else tracks.set(ref, new Track(hub, store, object, port, isRecords(object, port), options));
    }
    if (!isEqual(status, recorder.outs.rules.value)) recorder.outs.rules.set(status);
    if (recorder.outs.ports.value !== tracks.size) recorder.outs.ports.set(tracks.size);
    tellHub();
  };

  // --- What the hub must know ---

  /** Everything with history, also what is not recorded any more. */
  const tellHub = (without?: RecordedPort) => {
    const ports = new Map<string, string[]>();
    for (const { id, object, port } of store.ports()) {
      if (id !== without?.id) ports.set(object, [...(ports.get(object) ?? []), port]);
    }
    const changes = [...new Set([...ports.keys(), ...provided.keys()])].filter(
      (object) => objects.has(object) && !isEqual(ports.get(object) ?? [], provided.get(object) ?? []),
    );
    return Promise.all(
      changes.map(async (object) => {
        const mine = ports.get(object) ?? [];
        if (mine.length > 0) provided.set(object, mine);
        else provided.delete(object);
        try {
          await provide(object, mine);
        } catch (error) {
          hub.onWarning(`The history of ${object} cannot be read: ${(error as Error).message}`);
        }
      }),
    );
  };

  hub.types.watch((type) => {
    types.set(type.id, type);
    refresh();
  });
  const discovery = hub.discover("*", { internal: true });
  discovery
    .on("added", (object) => {
      objects.set(object.id, object);
      refresh();
    })
    .on("changed", (object) => {
      // This is known sooner than that its values are stale.
      if (!object.online) pauseAll(object.id, hub.status === "online");
      refresh();
    })
    .on("removed", ({ id }) => {
      pauseAll(id, true);
      objects.delete(id);
      provided.delete(id);
      refresh();
    });
  const pauseAll = (object: string, wasLost: boolean) => {
    for (const track of tracks.values()) if (track.object.id === object) track.pause(wasLost);
  };

  // --- Removing what is old ---

  let isCleaning = false;
  const cleanUp = async () => {
    if (isCleaning || isClosed) return;
    isCleaning = true;
    try {
      for (const row of store.ports()) {
        const hasValue = !row.port.startsWith("events.") && !isRecords(objects.get(row.object), row.port);
        let result = store.cleanUp(row, hasValue);
        while (result === false) {
          await Bun.sleep(20);
          if (isClosed) return;
          result = store.cleanUp(row, hasValue);
        }
        if (result !== "empty" || tracks.has(`${row.object}#${row.port}`)) continue;
        await tellHub(row);
        if (isClosed) return;
        store.remove(row);
      }
      store.shrink();
      showSize();
    } finally {
      isCleaning = false;
    }
  };
  const showSize = () => {
    const size = Math.round(store.size / 1e4) / 100;
    if (size !== recorder.outs.size.value) recorder.outs.size.set(size);
  };

  recorder.calls.forget.handle(({ object, port }) => {
    const row = store.find(object, port);
    if (!row) return;
    tracks.get(`${object}#${port}`)?.stop();
    tracks.delete(`${object}#${port}`);
    store.remove(row);
    refreshNow();
    showSize();
  });

  await discovery.ready;
  refresh();
  showSize();
  const timers = [setInterval(cleanUp, CLEAN_UP_MS), setInterval(showSize, SIZE_MS)];
  void cleanUp();

  return {
    store,
    cleanUp,
    /** Writes everything, and does not wait for anything, since the program may be about to end. */
    close() {
      if (isClosed) return;
      isClosed = true;
      clearTimeout(refreshTimer);
      for (const timer of timers) clearInterval(timer);
      discovery.stop();
      for (const track of tracks.values()) track.stop();
      store.close();
    },
  };
}
