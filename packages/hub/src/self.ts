// The hub shares itself as `Hub@1` (DESIGN 13.5), through the same API as everyone else.

import { type AuditEntry, type Broker, parsePermissions } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { version } from "../package.json";
import { type Clients, HUB_UID } from "./clients";

const UPDATE_MS = 1000;
const MAX_WARNINGS = 50;
const KEEP_AUDIT = 1000;
/** Dragging a slider is one action, and not hundreds. */
const SAME_ACTION_MS = 5000;

export interface Traffic {
  received: number;
  sent: number;
}

export class Self {
  readonly #hub: Hub;
  readonly #traffic: Traffic;
  #warnings: { time: number; text: string }[] = [];
  #publishWarnings: (() => void) | null = null;
  #emitAudit: ((entry: AuditEntry) => void) | null = null;
  readonly #recent = new Map<string, number>();
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(broker: Broker, traffic: Traffic, clients: Clients | null) {
    this.#traffic = traffic;
    this.#hub = createHub({ broker, uid: HUB_UID, name: "Hub", onWarning: console.warn });
    void this.#share(broker);
    if (clients) void this.#shareClients(broker, clients);
  }

  warn(text: string): void {
    console.warn(text);
    this.#warnings = [...this.#warnings, { time: Date.now(), text }].slice(-MAX_WARNINGS);
    this.#publishWarnings?.();
  }

  audit(entry: AuditEntry): void {
    const { by, action, target } = entry;
    // The clients tell about this in more detail themselves.
    if (target.startsWith(`${HUB_UID}/clients#`)) return;
    const now = Date.now();
    const key = `${by.client} ${by.user ?? ""} ${by.agent ?? ""} ${action} ${target}`;
    const isRepeated = now - (this.#recent.get(key) ?? 0) < SAME_ACTION_MS;
    if (action === "set") this.#recent.set(key, now);
    if (this.#recent.size > 1000) {
      for (const [old, time] of this.#recent) if (now - time > SAME_ACTION_MS) this.#recent.delete(old);
    }
    if (!isRepeated) this.#emitAudit?.(entry);
  }

  close(): void {
    clearInterval(this.#timer);
    this.#hub.close();
  }

  async #share(broker: Broker): Promise<void> {
    const self = await this.#hub.share("Hub@1", {
      key: "hub",
      name: "Hub",
      keep: { "events.audit": KEEP_AUDIT },
    });
    const { outs, events } = self;
    this.#emitAudit = ({ by, through, action, target, detail = "" }) =>
      events.audit.emit({ by: by.user ?? by.client, through: through?.client ?? "", agent: by.agent ?? "", action, target, detail });
    outs.version.set(version);
    outs.started.set(Date.now());
    this.#publishWarnings = () => outs.warnings.set(this.#warnings);
    this.#publishWarnings();

    let last = { ...this.#traffic, time: performance.now() };
    const update = () => {
      const { objects, links } = broker.stats;
      outs.objects.set(objects);
      outs.links.set(links);
      outs.clients.set(
        Object.fromEntries(broker.clients().map(({ uid, name, since }) => [uid, { name, since }])),
      );
      const now = { ...this.#traffic, time: performance.now() };
      const seconds = (now.time - last.time) / 1000;
      if (seconds < 0.5) return;
      const rate = (key: keyof Traffic) => Math.round((now[key] - last[key]) / seconds);
      outs.traffic.set({ received: rate("received"), sent: rate("sent") });
      last = now;
    };
    update();

    // Counts only while somebody is watching.
    const watched = new Set<string>();
    for (const name of ["objects", "links", "clients", "traffic"] as const) {
      outs[name].onDemand(({ active }) => {
        if (active) watched.add(name);
        else watched.delete(name);
        clearInterval(this.#timer);
        if (watched.size === 0) return;
        update();
        this.#timer = setInterval(update, UPDATE_MS);
      });
    }
  }

  async #shareClients(broker: Broker, clients: Clients): Promise<void> {
    const { outs, calls } = await this.#hub.share("Clients@1", { key: "clients", name: "Clients" });
    const publish = () => {
      const online = new Set(broker.clients().map(({ uid }) => uid));
      outs.clients.set(
        Object.fromEntries(
          clients.list().map(({ uid, name, permissions, approved, seen }) => [
            uid,
            { name, permissions, approved, seen, online: online.has(uid) },
          ]),
        ),
      );
      outs.waiting.set(
        Object.fromEntries(
          clients.requests().map(({ id, session: { uid, name, connection }, reason, code, wants, time }) => [
            id,
            { uid, name, code, wants, reason, time, address: connection.address ?? "" },
          ]),
        ),
      );
      outs.mandates.set(
        Object.fromEntries(
          broker.mandates().map(({ object, by: { client, user = "", agent = "" }, time }) => [object, { client, user, agent, time }]),
        ),
      );
      outs.agents.set(Object.fromEntries(clients.agents().map(({ id, permissions, time }) => [id, { permissions, time }])));
    };
    // Several changes often come together.
    let isWaiting = false;
    clients.onChange = () => {
      if (isWaiting) return;
      isWaiting = true;
      queueMicrotask(() => {
        isWaiting = false;
        publish();
      });
    };
    publish();

    // Only those with the permission `admin` can get here.
    calls.approve.handle(({ id, permissions }, { by }) => clients.approve(by, id, parsePermissions(permissions)));
    calls.refuse.handle(({ id }, { by }) => clients.refuse(by, id));
    calls.change.handle(({ uid, permissions }, { by }) =>
      clients.change(by, uid, parsePermissions(permissions)),
    );
    calls.remove.handle(({ uid }, { by }) => clients.remove(by, uid));
    calls.add.handle(({ uid, name, permissions }, { by }) => ({
      key: clients.add(by, uid, name, parsePermissions(permissions)),
    }));
    calls.endMandate.handle(({ object }, { by }) => broker.endMandate(by, object));
    calls.setAgent.handle(({ agent, permissions }, { by }) => clients.setAgent(by, agent, parsePermissions(permissions)));
    calls.resetAgent.handle(({ agent }, { by }) => clients.resetAgent(by, agent));
    calls.newKey.handle(({ uid }, { by }) => ({ key: clients.newKey(by, uid) }));
  }
}
