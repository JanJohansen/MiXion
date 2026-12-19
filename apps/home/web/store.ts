// The apps that can be shown, and what administrators see.

import type { Permissions } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { talksWith } from "@mixion/ui/frame";
import { createLists } from "@mixion/ui/lists";
import { partnerOf } from "@mixion/ui/talk-logic";
import { computed, inject, type InjectionKey, ref, shallowRef, watch } from "vue";
import type { PluginAbout, PluginSettings, PluginState } from "./logic";
import { createSound } from "./sound";

/** A web app, as the Host lists them at /apps.json. */
export interface WebApp {
  id: string;
  title: string;
  icon: string;
  /** Changes when the app is built. */
  version: number;
}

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

/** Whose permissions an object, such as a flow, has for good. And an agent with permissions of its own. */
export interface Mandate {
  device: string;
  user: string;
  /** The agent that did it for them, if it has permissions of its own. */
  agent: string;
  time: number;
}
export interface OwnPermissions {
  permissions: Permissions;
  time: number;
}

/** Who else than this computer can use MiXion, as the Host tells. */
export interface NetworkState {
  certificate: "none" | "own" | "letsencrypt" | "files";
  names: string[];
  suggested: string[];
  lost: string[];
  needsRestart: boolean;
}

export function createStore(hub: Hub) {
  const lists = createLists(hub);

  const about = shallowRef<Record<string, PluginAbout>>({});
  const states = shallowRef<Record<string, PluginState>>({});
  /** MiXion has a new version, which is used when it has been restarted. */
  const needsRestart = ref(false);
  // Without the permission to see the Host, they stay empty.
  hub.discover("mixion.Host@2").on("added", (host) => {
    host.port("outs.about").subscribe((value) => (about.value = (value ?? {}) as typeof about.value));
    host.port("outs.plugins").subscribe((value) => (states.value = (value ?? {}) as typeof states.value));
    // A web app may have been built while everything else is as before.
    host.port("outs.updated").subscribe((time) => time !== null && void readApps());
    host.port("outs.needsRestart").subscribe((value) => (needsRestart.value = value === true));
  });

  /** Null until they are known. */
  const apps = shallowRef<WebApp[] | null>(null);
  /** Of this page itself, when it was loaded. */
  let version: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const readApps = async () => {
    clearTimeout(retryTimer);
    try {
      const answer = await (await fetch("/apps.json", { cache: "no-store" })).json();
      version ??= answer.version;
      // MiXion was updated while this page was open.
      if (answer.version !== version) return location.reload();
      apps.value = answer.apps;
    } catch {
      // The Host is gone for a moment, or is still building the apps.
      retryTimer = setTimeout(readApps, 1000);
    }
  };
  watch(states, readApps, { immediate: true });
  // Also for those who may not see the Host.
  hub.onStatus((status) => status === "online" && void readApps());

  // Only administrators can see these.
  const isAdmin = ref(false);
  const devices = shallowRef<Record<string, Device>>({});
  const requests = shallowRef<Record<string, DeviceRequest>>({});
  const mandates = shallowRef<Record<string, Mandate>>({});
  const agents = shallowRef<Record<string, OwnPermissions>>({});
  const settings = shallowRef<Record<string, PluginSettings>>({});
  const deviceList = hub.object("hub/devices", "Devices@1");
  const pluginList = hub.object("host/plugins", "Plugins@1");
  const networkObject = hub.object("host/network", "Network@1");
  /** Null until it is known. */
  const network = shallowRef<NetworkState | null>(null);
  const tellNetwork = (change: Partial<NetworkState>) => {
    network.value = { certificate: "none", names: [], suggested: [], lost: [], needsRestart: false, ...network.value, ...change };
  };
  let stops: (() => void)[] = [];
  const update = () => {
    const may = hub.status === "online" && hub.permissions.admin;
    if (hub.status !== "online" && hub.status !== "waiting") return; // Back in a moment.
    if (may === isAdmin.value) return;
    isAdmin.value = may;
    for (const stop of stops.splice(0)) stop();
    devices.value = {};
    requests.value = {};
    mandates.value = {};
    agents.value = {};
    settings.value = {};
    network.value = null;
    if (!may) return;
    stops = [
      deviceList.outs.devices.subscribe((value) => (devices.value = (value ?? {}) as typeof devices.value)),
      deviceList.outs.waiting.subscribe((value) => (requests.value = (value ?? {}) as typeof requests.value)),
      deviceList.outs.mandates.subscribe((value) => (mandates.value = (value ?? {}) as typeof mandates.value)),
      deviceList.outs.agents.subscribe((value) => (agents.value = (value ?? {}) as typeof agents.value)),
      pluginList.outs.settings.subscribe((value) => (settings.value = (value ?? {}) as unknown as typeof settings.value)),
      ...((["certificate", "names", "suggested", "lost", "needsRestart"] as const).map((name) =>
        networkObject.port(`outs.${name}`).subscribe((value) => value !== null && value !== undefined && tellNetwork({ [name]: value })),
      )),
    ];
  };
  hub.onStatus(update);
  update();

  /** Those in flows are used there. */
  const partners = computed(() =>
    [...lists.objects.value.values()]
      .map(({ descriptor }) => descriptor)
      .filter(({ type, internal }) => !internal && lists.isA(type, "Agent@1"))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  return {
    hub,
    lists,
    sound: createSound(hub),
    /** The agents that somebody can talk with, and the one that the button talks with. */
    partners,
    partner: computed(() => partnerOf(talksWith.value, partners.value.map(({ id }) => id))),
    about,
    states,
    needsRestart,
    apps,
    isAdmin,
    devices,
    requests,
    mandates,
    agents,
    settings,
    waitingCount: computed(() => Object.keys(requests.value).length),
    deviceCalls: deviceList.calls,
    pluginCalls: pluginList.calls,
    network,
    networkCalls: networkObject.calls,
  };
}

export type Store = ReturnType<typeof createStore>;
export const storeKey: InjectionKey<Store> = Symbol("store");

export function useStore(): Store {
  return inject(storeKey)!;
}
