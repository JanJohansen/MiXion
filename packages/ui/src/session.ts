// A session and the harness that works with it, as a page shows them (DESIGN 14.7). What has been said
// comes from the session, and what happens now from the harness, which can be another one later.

import { afterRetries, type SessionEntry } from "@mixion/agent/entries";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useHub, useValue } from "@mixion/sdk/vue";
import { computed, ref, shallowRef, triggerRef, watch } from "vue";
import { useLists } from "./lists";
import { addPart, mergeSaved, type Part, type Partial } from "./session-logic";

export type SessionObject = RemoteObject<DefinitionOf<"Session@1">>;
export type HarnessObject = RemoteObject<DefinitionOf<"Harness@1">>;
export type SessionManagerObject = RemoteObject<DefinitionOf<"SessionManager@1">>;

/** How many entries are read at a time. */
const LATEST = 200;

/** The session manager, while the program of the app Chat runs. */
export function useSessionManager() {
  const { objects, isA } = useLists();
  return computed(
    () =>
      [...objects.value.values()].find(({ descriptor }) => descriptor.online && isA(descriptor.type, "SessionManager@1"))?.object as
        | SessionManagerObject
        | undefined,
  );
}

export function useSession(id: () => string) {
  const { objects } = useLists();
  const hub = useHub();
  const manager = useSessionManager();
  const session = computed(() => objects.value.get(id())?.object as unknown as SessionObject | undefined);
  const { value: harnessId } = useValue(() => session.value?.outs.harness);
  const harnessItem = computed(() => objects.value.get(harnessId.value ?? ""));
  const harness = computed(() => (harnessItem.value?.descriptor.online ? (harnessItem.value.object as unknown as HarnessObject) : undefined));

  // --- What is in the session ---

  const all = shallowRef<SessionEntry[]>([]);
  const hasEarlier = ref(false);
  /** Of the harness: the latest answer that it has written on. */
  const partial = shallowRef<Partial | null>(null);
  let known = new Set<string>();
  watch(
    session,
    (session, _, onCleanup) => {
      all.value = [];
      known = new Set();
      hasEarlier.value = false;
      partial.value = null;
      if (!session) return;
      let isStopped = false;
      const following = session.events.entry.follow({ last: LATEST });
      void (async () => {
        for await (const item of following) {
          if (isStopped) return;
          if ("gap" in item) continue;
          const { entry } = item.value as unknown as { entry: SessionEntry };
          if (known.has(entry.id)) continue;
          known.add(entry.id);
          all.value.push(entry);
          // Those that were there first all come from the history.
          if (item.run === "past" && all.value.length === LATEST) hasEarlier.value = true;
          triggerRef(all);
        }
      })();
      onCleanup(() => {
        isStopped = true;
        void following.return();
      });
    },
    { immediate: true, flush: "sync" },
  );
  async function loadEarlier(): Promise<void> {
    const { value: from } = session;
    const [first] = all.value;
    if (!from || !first) return;
    const found: SessionEntry[] = [];
    for (let cursor = ""; ; ) {
      const page = await from.events.entry.history({ to: first.time, last: LATEST, ...(cursor && { cursor }) });
      for (const item of page.entries) if (!("gap" in item)) found.push((item.value as unknown as { entry: SessionEntry }).entry);
      if (!(cursor = page.next)) break;
    }
    if (session.value !== from) return; // Another session is shown now.
    const added = found.filter(({ id }) => !known.has(id));
    for (const { id } of added) known.add(id);
    all.value = [...added, ...all.value];
    hasEarlier.value = found.length >= LATEST;
  }
  const entries = computed(() => afterRetries(all.value));

  // --- What the harness does now ---

  watch(
    harness,
    (harness, _, onCleanup) => {
      if (!harness) return;
      const stops = [
        harness.outs.partial.subscribe((saved) => (partial.value = mergeSaved(partial.value, saved))),
        harness.events.part.subscribe((part) => (partial.value = addPart(partial.value, part as Part))),
      ];
      onCleanup(() => stops.forEach((stop) => stop()));
    },
    { immediate: true },
  );
  const { value: status } = useValue(() => harness.value?.outs.status);
  const { value: error } = useValue(() => harness.value?.outs.error);
  const { value: requests } = useValue(() => harness.value?.outs.requests);
  const { value: queued } = useValue(() => harness.value?.outs.queued);
  const { value: speed } = useValue(() => harness.value?.outs.speed);

  return {
    session,
    harness,
    manager,
    entries,
    hasEarlier,
    loadEarlier,
    /** The answer that is being written, until the session has it. */
    writing: computed(() => {
      all.value;
      return partial.value && !known.has(partial.value.id) ? partial.value : null;
    }),
    status: computed(() => status.value ?? "idle"),
    error: computed(() => error.value ?? ""),
    requests: computed(() => requests.value ?? {}),
    queued: computed(() => queued.value ?? []),
    speed: computed(() => speed.value ?? 0),
    isBusy: computed(() => ["loading", "working", "waiting"].includes(status.value ?? "")),
    /** The session has a harness, whose plugin is not running. */
    isAway: computed(() => harnessItem.value !== undefined && !harness.value),
    /** The harness that works with the session, which is created if there is none. Call it before each message. */
    async open(): Promise<HarnessObject> {
      if (!manager.value) throw new Error("The program of the app Chat is not running");
      const { harness } = await manager.value.calls.open({ session: id() });
      return hub.object(harness, "Harness@1");
    },
  };
}
