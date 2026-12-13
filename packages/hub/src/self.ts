// The hub shares itself as `Hub@1` (DESIGN 13.5), through the same API as everyone else.

import type { Broker } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { version } from "../package.json";

export const HUB_UID = "hub";
const UPDATE_MS = 1000;
const MAX_WARNINGS = 50;

export interface Traffic {
  received: number;
  sent: number;
}

export class Self {
  readonly #hub: Hub;
  readonly #traffic: Traffic;
  #warnings: { time: number; text: string }[] = [];
  #publishWarnings: (() => void) | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(broker: Broker, traffic: Traffic) {
    this.#traffic = traffic;
    this.#hub = createHub({ broker, uid: HUB_UID, name: "Hub", onWarning: console.warn });
    void this.#share(broker);
  }

  warn(text: string): void {
    console.warn(text);
    this.#warnings = [...this.#warnings, { time: Date.now(), text }].slice(-MAX_WARNINGS);
    this.#publishWarnings?.();
  }

  close(): void {
    clearInterval(this.#timer);
    this.#hub.close();
  }

  async #share(broker: Broker): Promise<void> {
    const self = await this.#hub.share("Hub@1", { key: "hub", name: "Hub" });
    const { outs } = self;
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
}
