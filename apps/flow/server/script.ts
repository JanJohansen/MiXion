// Runs the code of a script node (DESIGN 11.4). The code runs once, when the node starts:
//
//   let stop;
//   ins.motion.onChange((motion) => {
//     clearTimeout(stop);
//     if (motion) outs.on.set(true);
//     else stop = setTimeout(() => outs.on.set(false), ins.seconds.value * 1000);
//   });
//
// Everything that it has started ends together with the node. To make that possible, the code
// gets timers of its own, and ports that can only be used while the node exists.

import type { OwnedObject } from "@mixion/sdk";
import { compile, failureText } from "./compile";

const SCOPE = [
  ...["ins", "outs", "events", "calls", "callers", "onStop"],
  ...["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
] as const;

export type Script = (...scope: unknown[]) => Promise<unknown>;
type Listener = (...args: any[]) => unknown;
type Timer = ReturnType<typeof setTimeout>;

export const compileScript = (code: string): Script => compile(code, SCOPE, "async") as Script;

/** Starts the script, and returns what stops it. `report` is told what is wrong, or null. */
export function runScript(
  script: Script,
  node: OwnedObject<any>,
  report: (text: string | null) => void,
): () => void {
  const { ins, outs, events, calls, callers } = (node as unknown as { definition: Record<string, object> }).definition;
  /** By the text of the function that failed. It is shown until the same function succeeds. */
  const failures = new Map<string, string>();
  const timers = new Set<Timer>();
  const cleanUps: Listener[] = [];
  let hasEnded = false;

  const run = async (part: Listener, ...args: unknown[]): Promise<unknown> => {
    try {
      const result = await part(...args);
      failures.delete(String(part));
      return result;
    } catch (error) {
      failures.set(String(part), failureText(error));
      throw error;
    } finally {
      if (!hasEnded) report([...failures.values()][0] ?? null);
    }
  };
  const start = (part: Listener, ...args: unknown[]): void => {
    if (!hasEnded) run(part, ...args).catch(() => {}); // It has been reported.
  };
  /** Also ends a loop that waits for something each time, when it uses a port again. */
  const requireNode = () => {
    if (hasEnded) throw new Error("The node has stopped");
  };
  const timer = (set: typeof setTimeout | typeof setInterval, isOnce: boolean) =>
    (part: Listener, ms?: number, ...args: unknown[]): Timer => {
      requireNode();
      const id = set(() => {
        if (isOnce) timers.delete(id);
        start(part, ...args);
      }, ms) as Timer;
      timers.add(id);
      return id;
    };
  const clear = (id: Timer | undefined) => {
    clearTimeout(id);
    if (id !== undefined) timers.delete(id);
  };

  // The code may change what it gets, such as by sorting a list.
  const copy = (value: unknown) => structuredClone(value);
  const scope: Record<(typeof SCOPE)[number], unknown> = {
    ins: handles(ins!, (name) => {
      const port = node.port(`ins.${name}`);
      return {
        ...notAValue(`ins.${name}`),
        get value() {
          return copy(port.value);
        },
        get stale() {
          return port.stale;
        },
        onChange: (listener: Listener) =>
          port.onChange((value, cause) => start(listener, copy(value), cause)),
      };
    }),
    outs: handles(outs!, (name) => {
      const port = node.port(`outs.${name}`);
      return {
        ...notAValue(`outs.${name}`),
        get value() {
          return copy(port.value);
        },
        set(value: unknown) {
          requireNode();
          port.set(value ?? null);
        },
      };
    }),
    events: handles(events!, (name) => ({
      emit(data: object = {}) {
        requireNode();
        node.port(`events.${name}`).emit(data);
      },
    })),
    calls: handles(calls!, (name) => ({
      handle: (handler: Listener) => node.port(`calls.${name}`).handle((args, cause) => run(handler, args, cause) as any),
    })),
    callers: handles(callers!, (name) => async (args: object = {}) => {
      requireNode();
      const result = await node.port(`callers.${name}`)(args);
      requireNode();
      return result;
    }),
    onStop: (cleanUp: Listener) => void cleanUps.push(cleanUp),
    setTimeout: timer(setTimeout, true),
    clearTimeout: clear,
    setInterval: timer(setInterval, false),
    clearInterval: clear,
  };
  start(script, ...SCOPE.map((name) => scope[name]));

  return () => {
    hasEnded = true;
    for (const id of timers) clearTimeout(id);
    for (const cleanUp of cleanUps) run(cleanUp).catch(() => {});
    report(null);
  };
}

/** Without this, `ins.power < 5` would always be false, and nobody would be told. */
const notAValue = (path: string) => ({
  [Symbol.toPrimitive](): never {
    throw new Error(`${path} is a port and not its value. Write ${path}.value`);
  },
});

function handles<T>(ports: object, handleFor: (name: string) => T): Record<string, T> {
  return Object.fromEntries(Object.keys(ports).map((name) => [name, handleFor(name)]));
}
