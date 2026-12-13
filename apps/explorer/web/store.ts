// What all views of the Explorer use.

import type { Permissions } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { createLists } from "@mixion/ui/lists";
import { inject, type InjectionKey, ref, shallowRef } from "vue";
import { routeTo } from "./route";

/** An approved device, and one that asks for something, as the hub describes them. */
export interface Device {
  name: string;
  permissions: Permissions;
  approved: number;
  seen: number;
  online: boolean;
}
export interface DeviceRequest {
  uid: string;
  name: string;
  code: string;
  wants: Permissions;
  reason: "new" | "no key" | "more";
  address: string;
  time: number;
}

export function createStore(hub: Hub) {
  const lists = createLists(hub, { urlOf: (id) => routeTo("object", id) });

  // Only administrators can see these.
  const isAdmin = ref(false);
  const devices = shallowRef<Record<string, Device>>({});
  const requests = shallowRef<Record<string, DeviceRequest>>({});
  const deviceList = hub.object("hub/devices", "Devices@1");
  let stops: (() => void)[] = [];
  const update = () => {
    const may = hub.status === "online" && hub.permissions.admin;
    if (hub.status !== "online" && hub.status !== "waiting") return; // Back in a moment.
    if (may === isAdmin.value) return;
    isAdmin.value = may;
    for (const stop of stops.splice(0)) stop();
    devices.value = {};
    requests.value = {};
    if (!may) return;
    stops = [
      deviceList.outs.devices.subscribe((value) => (devices.value = (value ?? {}) as typeof devices.value)),
      deviceList.outs.waiting.subscribe((value) => (requests.value = (value ?? {}) as typeof requests.value)),
    ];
  };
  hub.onStatus(update);
  update();

  return {
    hub,
    isAdmin,
    devices,
    requests,
    deviceCalls: deviceList.calls,
    lists,
    ...lists,
  };
}

export type Store = ReturnType<typeof createStore>;
export const storeKey: InjectionKey<Store> = Symbol("store");

export function useStore(): Store {
  return inject(storeKey)!;
}
