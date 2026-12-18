// What the flow server knows about everything that can be used in a flow.

import type { Descriptor, LinkInfo, Offer, ResolvedType } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import type { Surroundings } from "../shared/flow";

export class World implements Surroundings {
  readonly objects = new Map<string, Descriptor>();
  readonly links = new Map<string, LinkInfo>();
  readonly #types = new Map<string, ResolvedType>();
  readonly #offers = new Map<string, Offer>();
  readonly #listeners = new Set<() => void>();
  #isReady = false;

  constructor(readonly hub: Hub) {
    const changed = () => {
      if (this.#isReady) for (const listener of this.#listeners) listener();
    };
    const keep = <T extends { id: string }>(
      items: Map<string, T>,
      source: { watch(onFound: (item: T) => void, onRemoved: (item: T) => void): void },
    ) =>
      source.watch(
        (item) => {
          items.set(item.id, item);
          changed();
        },
        ({ id }) => {
          items.delete(id);
          changed();
        },
      );
    keep(this.#types, hub.types);
    keep(this.#offers, hub.offers);
    keep(this.links, hub.links);
    const setObject = ({ descriptor }: { descriptor: Descriptor }) => {
      this.objects.set(descriptor.id, descriptor);
      changed();
    };
    hub
      .discover("*", { internal: true })
      .on("added", setObject)
      .on("changed", setObject)
      .on("removed", ({ id }) => {
        this.objects.delete(id);
        changed();
      });

    const onStatus = async () => {
      if (hub.status !== "online") {
        this.#isReady = false;
        return;
      }
      if (this.#isReady) return;
      // The hub answers in order. After this answer, it has told about everything above.
      await Promise.resolve();
      await hub.describe("Flow@1").catch(() => {});
      this.#isReady = hub.status === "online";
      changed();
    };
    hub.onStatus(() => void onStatus());
    void onStatus();
  }

  /** False until everything that exists is known, also after a lost connection. */
  get isReady(): boolean {
    return this.#isReady;
  }

  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }

  type(id: string): ResolvedType | undefined {
    return this.#types.get(id);
  }

  typeOfObject(id: string): string | undefined {
    return this.objects.get(id)?.type;
  }

  get offers(): Offer[] {
    return [...this.#offers.values()];
  }

  isOffered(type: string): boolean {
    return [...this.#offers.values()].some((offer) => offer.type === type);
  }

  isA = (id: string, ancestor: string): boolean =>
    id === ancestor || (this.#types.get(id)?.lineage.includes(ancestor) ?? false);
}
