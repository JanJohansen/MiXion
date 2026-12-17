// The looks that plugins have made for their own types (DESIGN 11.8).

import type { Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import type { Body, ControlList, ControlNode } from "@mixion/sdk/controls";
import { inject, type InjectionKey, shallowRef } from "vue";

const LOOK_MS = 10_000;
const isSize = (value: unknown, least: number, most: number) => typeof value === "number" && value >= least && value <= most;

/** What can be used of what a plugin exports. The sizes decide where nodes and links are drawn. */
export function bodiesIn(exported: unknown, onProblem: (text: string) => void): Map<string, Body> {
  const bodies = new Map<string, Body>();
  if (typeof exported !== "object" || exported === null) {
    onProblem('it must have "export default defineControls({ … })"');
    return bodies;
  }
  for (const [type, control] of Object.entries(exported as ControlList)) {
    const body = control?.body;
    if (!body) continue;
    if (typeof body.show !== "function") onProblem(`${type} has no function "show"`);
    else if (!isSize(body.height, 20, 1000)) onProblem(`${type} must have a height from 20 to 1000`);
    else if (body.width !== undefined && !isSize(body.width, 100, 1000)) onProblem(`${type} must have a width from 100 to 1000`);
    else bodies.set(type, body);
  }
  return bodies;
}

export interface ControlsOptions {
  /** What the Host has, see /controls.json. */
  list?: () => Promise<{ id: string; title: string; address: string }[]>;
  load?: (address: string) => Promise<{ default?: unknown }>;
  warn?: (text: string) => void;
}

/**
 * Reads the controls of all plugins, and again when one has changed, has been approved or has been
 * turned off.
 */
export function createControls({
  list = async () => (await fetch("/controls.json", { cache: "no-store" })).json(),
  load = (address) => import(/* @vite-ignore */ address),
  warn = console.warn,
}: ControlsOptions = {}) {
  const bodies = shallowRef(new Map<string, Body>());
  const known = new Map<string, { address: string; bodies: Map<string, Body> }>();
  /** Addresses that failed. They are tried again, since the Host may have been gone, but told once. */
  const failed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isStopped = false;

  async function look(): Promise<void> {
    // The Host is gone for a moment, or is not there while an app is developed.
    const found = await list().catch(() => null);
    if (!found) return;
    let isChanged = false;
    for (const id of [...known.keys()]) {
      if (!found.some((plugin) => plugin.id === id)) isChanged = known.delete(id);
    }
    await Promise.all(
      found.map(async ({ id, title, address }) => {
        if (known.get(id)?.address === address) return;
        const onProblem = (text: string) => warn(`The controls of ${title} cannot be used: ${text}`);
        try {
          const module = await load(address);
          known.set(id, { address, bodies: bodiesIn(module.default, onProblem) });
          isChanged = true;
        } catch (error) {
          if (!failed.has(address)) onProblem((error as Error).message);
          failed.add(address);
        }
      }),
    );
    if (isChanged) bodies.value = new Map([...known.values()].flatMap(({ bodies }) => [...bodies]));
  }
  const repeat = async () => {
    await look();
    if (!isStopped) timer = setTimeout(repeat, LOOK_MS);
  };
  return {
    bodies,
    look,
    start: () => void repeat(),
    stop() {
      isStopped = true;
      clearTimeout(timer);
    },
  };
}

export type PluginControls = ReturnType<typeof createControls>;
export const controlsKey: InjectionKey<PluginControls> = Symbol("controls");
export const useControls = (): PluginControls | undefined => inject(controlsKey, undefined);

/**
 * Lets a plugin fill an element. A mistake in it is told, and does not stop the page. Returns what
 * ends it.
 */
export function showBody(
  { show }: Body,
  area: HTMLElement,
  object: Pick<RemoteObject, "id" | "port"> & { descriptor: { name: string } },
  onProblem: (text: string) => void,
): () => void {
  const ends: (() => void)[] = [];
  let isEnded = false;
  const told = <A extends unknown[]>(action: (...args: A) => unknown) => (...args: A) => {
    if (isEnded) return;
    try {
      // It may be an async function.
      void Promise.resolve(action(...args)).catch((error) => onProblem(textOf(error)));
    } catch (error) {
      onProblem(textOf(error));
    }
  };
  const tell = async <T>(work: () => Promise<T>, otherwise: T): Promise<T> => {
    try {
      const result = await work();
      if (!isEnded) onProblem("");
      return result;
    } catch (error) {
      if (!isEnded) onProblem(textOf(error));
      return otherwise;
    }
  };
  const part = (name: string, ...kinds: string[]): any => {
    const [kind = "", port] = name.split(".");
    if (!kinds.includes(kind) || !port) throw new Error(`"${name}" must be a port such as "${kinds[0]}.name"`);
    return object.port(name as `outs.${string}`);
  };
  const node: ControlNode = {
    id: object.id,
    name: object.descriptor.name,
    watch: (name, onValue) => void ends.push(part(name, "ins", "outs").subscribe(told(onValue))),
    listen(name, onData, { onOpen = () => {}, onClose = () => {}, ...options } = {}) {
      const end = part(name, "ins", "outs").listen(told(onData), { ...options, onOpen: told(onOpen), onClose: told(onClose) });
      ends.push(end);
      return end;
    },
    on: (name, onEvent) => void ends.push(part(name, "events").subscribe(told(onEvent))),
    set: (name, value) => tell(async () => (await part(name, "ins").set(value), true), false),
    call: (name, args: Record<string, Json> = {}) => tell(async () => (await part(name, "calls")(args)) ?? null, null),
  };
  told(() => {
    const end = show({ area, node });
    if (typeof end === "function") ends.push(end);
    return end;
  })();
  return () => {
    if (isEnded) return;
    isEnded = true;
    for (const end of ends) {
      try {
        end();
      } catch (error) {
        console.warn(error);
      }
    }
    area.replaceChildren();
  };
}

const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
