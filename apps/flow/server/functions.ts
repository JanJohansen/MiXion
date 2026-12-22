// Functions and scripts: node types whose code is written by the user (DESIGN 11.4).
//
// The code of a function is the body of a function that gets the inputs and returns the outputs,
// such as `return { output: ins.a + ins.b }`, and script.ts tells what the code of a script is
// like. Both run in this process and can do everything that the flow server can, so using the
// object that is shared here needs the permission `code`.

import { checkValue, isEqual, isPlainObject, type Json, MixionError, parseDefinition, type ResolvedType, type TypeDef } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject, ValueOf } from "@mixion/sdk";
import { computeOuts, NOT_SET } from "@mixion/sdk/node-type";
import { compile, failureText } from "./compile";
import type { Engine } from "./engine";
import type { Flows } from "./flows";
import type { OldFiles } from "./old-files";
import { compileScript, runScript } from "./script";
import type { World } from "./world";

/** A function has no events, calls and call outputs. */
type Content = Pick<TypeDef, "events" | "calls" | "callers"> & Required<Pick<TypeDef, "ins" | "outs">> & { code: string; icon?: string };

/**
 * Each change makes a new version, also when only the code is different. Nodes keep the version
 * that they have until somebody updates them in the editor.
 */
export interface Versions {
  version: number;
  versions: Record<string, Content>;
}

type Shared = DefinitionOf<"Functions@1">["outs"];

type Offered = Awaited<ReturnType<Hub["offer"]>>;

const FUNCTION = "function.";
const SCRIPT = "script.";
const NAME = /^[A-Z][A-Za-z0-9]{0,63}$/;
/** Scripts that were saved before there were call outputs do not have the field. */
const NO_CALLERS = { callers: {} };
const isScript = (key: string) => key.startsWith(SCRIPT);
const nameOf = (type: string) => type.slice(0, type.lastIndexOf("@"));
const labelOf = (key: string) => key.slice(key.indexOf(".") + 1);

export class Functions {
  /** By type name, such as "function.Sum" or "script.HallLight". */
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

  /** Offers everything. Call it before the flows start, since they need them. */
  async start(old: OldFiles<Versions>): Promise<void> {
    // The keys of flows are in lower case, so this one is free.
    const options = { key: "Functions", name: "Functions and scripts", persist: true };
    this.#object = await this.hub.share("Functions@1", options);
    for (const [key, versions] of old.found) this.#functions.set(key, versions);
    const { functions, scripts } = this.#object.outs;
    for (const { type, old, ...newest } of Object.values({ ...functions.value, ...scripts.value })) {
      const version = Number(type.split("@")[1]);
      const key = nameOf(type);
      const versions = Object.entries({ ...old, [version]: newest }).map(([number, content]) => [number, isScript(key) ? { ...NO_CALLERS, ...(content as Content) } : content]);
      this.#functions.set(key, { version, versions: Object.fromEntries(versions) });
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
    const { save, saveScript, remove, try: attempt } = this.#object.calls;
    save.handle(async ({ name, ...content }) => ({
      type: await this.#inTurn(() => this.#save(FUNCTION + name, content as Content)),
    }));
    saveScript.handle(async ({ name, ...content }) => ({
      type: await this.#inTurn(() => this.#save(SCRIPT + name, content as Content)),
    }));
    remove.handle(({ name }) => this.#inTurn(() => this.#remove(name)));
    attempt.handle(({ ins, outs, code, values }) => ({ outs: tryFunction({ ins, outs, code } as Content, values as Record<string, Json>) }));
  }

  /**
   * Forgets old versions that no flow has. They are kept until a restart, so that undo works.
   * Call it when all flows are there.
   */
  async prune(): Promise<void> {
    if (!this.flows.isComplete) return; // Nobody could get the code back.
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

  async #save(key: string, { icon: given, ...written }: Content): Promise<string> {
    const name = labelOf(key);
    if (!NAME.test(name) && !this.#functions.has(key)) {
      throw new MixionError("invalid_value", "The name must start with A-Z, and have only letters and digits");
    }
    // Functions and scripts are in the same palette, so a name is only used once.
    const isSame = (used: string) => labelOf(used).toLowerCase() === name.toLowerCase();
    const other = [...this.#functions.keys()].find((used) => used !== key && isSame(used));
    if (other) throw new MixionError("invalid_value", `The name is too close to ${labelOf(other)}, which exists already`);
    if (!isScript(key) && Object.keys(written.outs).length === 0) {
      throw new MixionError("invalid_value", "It needs at least one output");
    }
    const stored = this.#functions.get(key) ?? { version: 0, versions: {} };
    const icon = given || stored.versions[stored.version]?.icon;
    const content: Content = { ...written, ...(icon && { icon }) };
    if (isEqual(stored.versions[stored.version], content)) return `${key}@${stored.version}`;
    // The hub remembers the types of functions that were removed, and they cannot be changed.
    let version = stored.version + 1;
    while (this.world.type(`${key}@${version}`)) version++;

    const type = await this.#offer(key, version, content);
    stored.version = version;
    stored.versions[version] = content;
    this.#functions.set(key, stored);
    this.#publish();
    return type;
  }

  async #remove(name: string): Promise<void> {
    const key = [...this.#functions.keys()].find((key) => labelOf(key) === name);
    const stored = key && this.#functions.get(key);
    if (!stored) throw new MixionError("not_found", `There is no function or script ${name}`);
    const flows = this.flows.using((type) => nameOf(type) === key);
    if (flows.length > 0) throw new MixionError("failed", `It is used in: ${flows.join(", ")}`);
    for (const version of Object.keys(stored.versions)) await this.#withdraw(`${key}@${version}`);
    this.#functions.delete(key);
    this.#publish();
  }

  async #offer(key: string, version: number, { code, icon = isScript(key) ? "code" : "function", ...ports }: Content): Promise<string> {
    const start = isScript(key) ? this.#scriptStarter(code) : this.#functionStarter(code);
    const description = isScript(key) ? "A script" : "A function";
    const type: string = await this.hub.defineType({ name: key, version, description, icon, ...ports });
    const { outs } = await this.hub.describe(type);
    const label = labelOf(key);
    const category = isScript(key) ? "Scripts" : "Functions";
    const offered = await this.hub.offer(type, { label, category }, (given) =>
      start(given as unknown as OwnedObject<any>, outs),
    );
    this.#offered.set(type, offered);
    return type;
  }

  #scriptStarter(code: string): Starter {
    const script = compileScript(code);
    return (node) => runScript(script, node, (text) => this.engine.setFailure(node.id, text));
  }

  #functionStarter(code: string): Starter {
    const run = compile(code, ["ins"]) as (ins: Record<string, unknown>) => unknown;
    return (node, outs) => {
      computeOuts(node, (ins) => {
        try {
          const result = run(copyOf(ins));
          checkOuts(result, outs);
          this.engine.setFailure(node.id, null);
          return result;
        } catch (error) {
          if (error === NOT_SET) throw error;
          this.engine.setFailure(node.id, failureText(error));
          return {};
        }
      });
      return () => this.engine.setFailure(node.id, null);
    };
  }

  async #withdraw(type: string): Promise<void> {
    await this.#offered.get(type)?.remove();
    this.#offered.delete(type);
  }

  #publish(): void {
    const listOf = (prefix: string) => {
      const found = [...this.#functions].filter(([key]) => key.startsWith(prefix));
      const list = found.map(([key, { version, versions }]) => {
        const { [version]: newest, ...old } = versions;
        return [key.slice(prefix.length), { type: `${key}@${version}`, ...newest!, old }];
      });
      return Object.fromEntries(list);
    };
    const { functions, scripts } = this.#object.outs;
    functions.set(listOf(FUNCTION) as ValueOf<Shared["functions"]>);
    scripts.set(listOf(SCRIPT) as ValueOf<Shared["scripts"]>);
  }
}

/** Gives the node something to do, and returns what ends it. */
type Starter = (node: OwnedObject<any>, outs: ResolvedType["outs"]) => () => void;

function checkOuts(result: unknown, outs: ResolvedType["outs"]): asserts result is Record<string, unknown> {
  if (!isPlainObject(result)) throw new Error("it must return the outputs, as in: return { output: 1 }");
  for (const [name, value] of Object.entries(result)) {
    if (!Object.hasOwn(outs, name)) throw new Error(`there is no output "${name}"`);
    const problem = checkValue(outs[name]!, value ?? null);
    if (problem) throw new Error(`${[name, problem.path].filter(Boolean).join(".")} ${problem.message}`);
  }
}

/** Runs a function once. Nothing is saved, and no node is made. */
function tryFunction({ ins, outs, code }: Content, values: Record<string, Json>): Record<string, Json> {
  const types = parseDefinition({ name: "function.Trial", version: 1, ins, outs });
  const given = Object.fromEntries(Object.entries(types.ins).map(([name, type]) => [name, values[name] ?? type.default ?? null]));
  for (const [name, value] of Object.entries(given)) {
    if (value === null) throw new MixionError("invalid_value", `${name} needs a value`);
    const problem = checkValue(types.ins[name]!, value);
    if (problem) throw new MixionError("invalid_value", `${[name, problem.path].filter(Boolean).join(".")} ${problem.message}`);
  }
  const run = compile(code, ["ins"]) as (ins: Record<string, unknown>) => unknown;
  try {
    const result = run(copyOf(given));
    checkOuts(result, types.outs);
    return result as Record<string, Json>;
  } catch (error) {
    throw new MixionError("failed", failureText(error));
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
