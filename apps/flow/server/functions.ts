// Function blocks: operators whose code is written by the user (DESIGN 11.4).
//
// The code is the body of a function that gets the ins and returns the outs, such as
// `return { output: ins.a + ins.b }`. It runs in this process and can do everything that the
// flow server can, so the hub only lets administrators see and use the object that is shared here.

import { checkValue, isEqual, isPlainObject, type Json, MixionError, type TypeDef } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject, ValueOf } from "@mixion/sdk";
import { computeOuts, NOT_SET } from "@mixion/sdk/operator";
import type { Engine } from "./engine";
import type { Flows } from "./flows";
import type { OldFiles } from "./old-files";
import type { World } from "./world";

type PortDefs = NonNullable<TypeDef["ins"]>;

interface Content {
  ins: PortDefs;
  outs: PortDefs;
  code: string;
}

/**
 * Each change makes a new version, also when only the code is different. Active flows keep the
 * version they were deployed with, so nothing happens in them until the next deploy.
 */
export interface Versions {
  version: number;
  versions: Record<string, Content>;
}

type Shared = ValueOf<DefinitionOf<"Functions@1">["outs"]["functions"]>;

type Offered = Awaited<ReturnType<Hub["offer"]>>;

const NAME = /^[A-Z][A-Za-z0-9]{0,63}$/;
const PREFIX = "function.";
const nameOf = (type: string) => type.slice(0, type.lastIndexOf("@"));

export class Functions {
  /** By type name, such as "function.Sum". */
  readonly #functions = new Map<string, Versions>();
  readonly #offered = new Map<string, Offered>();
  #object!: OwnedObject<DefinitionOf<"Functions@1">>;
  #last: Promise<unknown> = Promise.resolve();

  constructor(
    readonly hub: Hub,
    readonly world: World,
    readonly engine: Engine,
    readonly flows: Flows,
  ) {}

  /** Offers all functions. Call it before the flows start, since they need them. */
  async start(old: OldFiles<Versions>): Promise<void> {
    // The keys of flows are in lower case, so this one is free.
    const options = { key: "Functions", name: "Function blocks", persist: true };
    this.#object = await this.hub.share("Functions@1", options);
    for (const [key, versions] of old.found) this.#functions.set(key, versions);
    for (const [name, { type, old, ...newest }] of Object.entries(this.#object.outs.functions.value ?? {})) {
      const version = Number(type.split("@")[1]);
      this.#functions.set(PREFIX + name, { version, versions: { ...old, [version]: newest } as Versions["versions"] });
    }
    this.#publish();
    old.finish();

    for (const [key, stored] of this.#functions) {
      for (const [version, content] of Object.entries(stored.versions)) {
        await this.#offer(key, Number(version), content).catch((error) =>
          this.hub.onWarning(`${key}@${version} is not used: ${error.message}`),
        );
      }
    }
    const { save, remove } = this.#object.calls;
    save.handle(async (given) => {
      const type = await this.#inTurn(() => this.#save(given as unknown as Content & { name: string }));
      return { type };
    });
    remove.handle(({ name }) => this.#inTurn(() => this.#remove(name)));
  }

  /** Forgets old versions that no flow has. They are kept until a restart, so that undo works. */
  async prune(): Promise<void> {
    for (const [key, stored] of this.#functions) {
      const isUsed = (version: string) => this.flows.using((type) => type === `${key}@${version}`).length > 0;
      const old = Object.keys(stored.versions).filter(
        (version) => Number(version) !== stored.version && !isUsed(version),
      );
      for (const version of old) {
        delete stored.versions[version];
        await this.#withdraw(`${key}@${version}`);
      }
    }
    this.#publish();
  }

  /** Two changes at the same time would otherwise get the same version. */
  #inTurn<T>(change: () => Promise<T>): Promise<T> {
    const result = this.#last.then(change);
    this.#last = result.catch(() => {});
    return result;
  }

  async #save({ name, ins, outs, code }: Content & { name: string }): Promise<string> {
    if (!NAME.test(name)) {
      throw new MixionError("invalid_value", "The name must start with A-Z, and have only letters and digits");
    }
    const key = PREFIX + name;
    const other = [...this.#functions.keys()].find((used) => used.toLowerCase() === key.toLowerCase());
    if (other && other !== key) {
      throw new MixionError("invalid_value", `The name is too close to ${other.slice(PREFIX.length)}`);
    }
    if (Object.keys(outs).length === 0) throw new MixionError("invalid_value", "It needs at least one out");

    const content: Content = { ins, outs, code };
    const stored = this.#functions.get(key) ?? { version: 0, versions: {} };
    if (isEqual(stored.versions[stored.version], content)) return `${key}@${stored.version}`;
    // The hub remembers the types of functions that were removed, and they cannot be changed.
    let version = stored.version + 1;
    while (this.world.type(`${key}@${version}`)) version++;

    const type = await this.#offer(key, version, content);
    stored.version = version;
    stored.versions[version] = content;
    this.#functions.set(key, stored);
    this.#publish();
    await this.flows.upgrade(key, await this.hub.describe(type));
    return type;
  }

  async #remove(name: string): Promise<void> {
    const key = PREFIX + name;
    const stored = this.#functions.get(key);
    if (!stored) throw new MixionError("not_found", `There is no function ${name}`);
    const flows = this.flows.using((type) => nameOf(type) === key);
    if (flows.length > 0) throw new MixionError("failed", `It is used in: ${flows.join(", ")}`);
    for (const version of Object.keys(stored.versions)) await this.#withdraw(`${key}@${version}`);
    this.#functions.delete(key);
    this.#publish();
  }

  async #offer(key: string, version: number, { ins, outs, code }: Content): Promise<string> {
    const run = compile(code);
    const label = key.slice(PREFIX.length);
    const type = await this.hub.defineType({ name: key, version, description: "A function block", ins, outs });
    const { outs: ports } = await this.hub.describe(type);
    const offered = await this.hub.offer(type as string, { label, category: "Functions" }, (given) => {
      const node = given as unknown as OwnedObject<any>;
      computeOuts(node, (ins) => {
        try {
          const result = run(copyOf(ins));
          check(result);
          this.engine.setFailure(node.id, null);
          return result;
        } catch (error) {
          if (error === NOT_SET) throw error;
          this.engine.setFailure(node.id, `The code failed: ${(error as Error)?.message ?? error}`);
          return {};
        }
      });
      return () => this.engine.setFailure(node.id, null);
    });
    this.#offered.set(type, offered);
    return type;

    function check(result: unknown): asserts result is Record<string, unknown> {
      if (!isPlainObject(result)) throw new Error("it must return the outs, as in: return { output: 1 }");
      for (const [name, value] of Object.entries(result)) {
        if (!Object.hasOwn(ports, name)) throw new Error(`there is no out "${name}"`);
        const problem = checkValue(ports[name]!, value ?? null);
        if (problem) throw new Error(`${[name, problem.path].filter(Boolean).join(".")} ${problem.message}`);
      }
    }
  }

  async #withdraw(type: string): Promise<void> {
    await this.#offered.get(type)?.remove();
    this.#offered.delete(type);
  }

  #publish(): void {
    const list = [...this.#functions].map(([key, { version, versions }]) => {
      const { [version]: newest, ...old } = versions;
      return [key.slice(PREFIX.length), { type: `${key}@${version}`, ...newest!, old }];
    });
    this.#object.outs.functions.set(Object.fromEntries(list) as Shared);
  }
}

type Run = (ins: Record<string, unknown>) => unknown;

/** The types are removed, and not checked. */
function compile(code: string): Run {
  try {
    const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(`function run(ins) {\n${code}\n}`);
    return new Function(`"use strict";\n${js}\nreturn run;`)() as Run;
  } catch (error) {
    // Bun gives one mistake as it is, and several in a list.
    const mistakes = error instanceof AggregateError ? error.errors : [error];
    const list = mistakes.map(({ message, position }) => {
      const line = position?.line ? `line ${position.line - 1}: ` : "";
      return { path: "code", message: `${line}${message}` };
    });
    throw new MixionError("invalid_value", "The code has mistakes", list);
  }
}

/** The code may change what it gets, such as by sorting a list. A value is only read when needed. */
function copyOf(ins: Record<string, Json>): Record<string, unknown> {
  const copy = {};
  for (const name of Object.keys(ins)) {
    const set = (value: unknown) =>
      Object.defineProperty(copy, name, { value, writable: true, enumerable: true, configurable: true });
    const get = () => {
      const value = structuredClone(ins[name]);
      set(value);
      return value;
    };
    Object.defineProperty(copy, name, { get, set, enumerable: true, configurable: true });
  }
  return copy;
}
