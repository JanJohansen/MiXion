// What the programs of plugins must know, such as an address and a token (DESIGN 14.2).

import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  checkValue,
  isPlainObject,
  isEqual,
  isStream,
  isVariable,
  type Json,
  MixionError,
  own,
  type Port,
  parsePortType,
  type Problem,
} from "@mixion/core";
import type { Found } from "./detect";

export interface Setting {
  type: Port;
  /** It is never shown again. */
  isSecret: boolean;
  /** For a map of structs, such as servers that each have a key: the fields that are secret. */
  secretFields?: string[];
}

const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
/** The name of an entry is a part of "servers.openrouter.key", and often of an object's id. */
const ENTRY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;

/** Reads `mixion.settings` in a package.json. */
export function parseSettings(input: unknown): Record<string, Setting> {
  if (input === undefined) return {};
  if (!isPlainObject(input)) throw new Error('"settings" must be an object');
  return Object.fromEntries(
    Object.entries(input).map(([name, raw]) => {
      const fail = (text: string): never => {
        throw new Error(`the setting "${name}" ${text}`);
      };
      if (!NAME.test(name)) fail("must have a name with letters, digits and _");
      const { secret = false, ...given } = isPlainObject(raw) ? raw : { type: raw };
      if (typeof secret !== "boolean") fail('must have true or false as "secret"');
      const { rest, secretFields } = takeSecretFields(given);
      const warnings: Problem[] = [];
      let type: Port;
      try {
        type = parsePortType(rest, warnings) as Port;
      } catch (error) {
        return fail(`is not valid: ${(error as Error).message}`);
      }
      // Elsewhere these are ignored, but a misspelled "secret" would show the secret.
      if (warnings.length > 0) fail(`has the unknown option "${warnings[0]!.path}"`);
      if (isStream(type) || isVariable(type)) fail("must have a type with values");
      if (secret && type.type !== "string") fail("must be a string, since it is secret");
      for (const field of secretFields) {
        const fields = type.type === "map" && type.items.type === "struct" ? type.items.fields : {};
        if (fields[field]?.type !== "string") fail(`must have a string as "${field}", since it is secret`);
      }
      return [name, { type, isSecret: secret as boolean, ...(secretFields.length > 0 && { secretFields }) }];
    }),
  );
}

/** Finds `secret` in the fields of a map of structs. They can be left out, since they are stored apart. */
function takeSecretFields(given: Record<string, unknown>): { rest: Record<string, unknown>; secretFields: string[] } {
  const { items } = given;
  if (given.type !== "map" || !isPlainObject(items) || !isPlainObject(items.fields)) return { rest: given, secretFields: [] };
  const secretFields: string[] = [];
  const fields = Object.entries(items.fields).map(([name, raw]) => {
    if (!isPlainObject(raw) || raw.secret !== true) return [name, raw];
    secretFields.push(name);
    const { secret: _, ...field } = raw;
    return [name, field.type === "string" ? { default: "", ...field } : field];
  });
  return { rest: { ...given, items: { ...items, fields: Object.fromEntries(fields) } }, secretFields };
}

type Entries = Record<string, Record<string, Json>>;
const secretName = (setting: string, entry: string, field: string) => `${setting}.${entry}.${field}`;

function withSecrets(setting: string, entries: Entries, fields: string[], secrets: Record<string, string>): Json {
  return Object.fromEntries(
    Object.entries(entries).map(([entry, values]) => {
      const found = fields.map((field) => [field, own(secrets, secretName(setting, entry, field)) ?? ""]);
      return [entry, { ...values, ...Object.fromEntries(found) }];
    }),
  );
}

/** A list of things that the program needs must have at least one. */
function isEmpty(type: Port, value: Json | undefined): boolean {
  return type.type === "map" ? Object.keys(value ?? {}).length === 0 : (value ?? "") === "";
}

interface Stored {
  values: Record<string, Json>;
  /**
   * Apart from the others, so that they stay secret if a later version of the plugin forgets to
   * say so. One in an entry is called "servers.openrouter.key".
   */
  secrets: Record<string, string>;
}

interface WithSettings {
  id: string;
  settings: Record<string, Setting>;
}

export class SettingsStore {
  readonly #file: string;

  constructor(folder: string) {
    this.#file = join(folder, "settings.json");
  }

  /** Everything that the program gets, also what is secret. */
  valuesFor({ id, settings }: WithSettings): Record<string, Json> {
    const stored = this.#read()[id];
    const result: Record<string, Json> = {};
    for (const [name, { type, isSecret, secretFields }] of Object.entries(settings)) {
      const value = own((isSecret ? stored?.secrets : stored?.values) ?? {}, name) as Json | undefined;
      // A later version of the plugin may want something else.
      const isUsable = value !== undefined && checkValue(type, value) === null;
      const used = isUsable ? value : type.default;
      if (used === undefined) continue;
      result[name] = secretFields ? withSecrets(name, used as Entries, secretFields, stored?.secrets ?? {}) : used;
    }
    return result;
  }

  /** The settings that must be filled in before the program can start. */
  missingFor(plugin: WithSettings): string[] {
    const values = this.valuesFor(plugin);
    return Object.entries(plugin.settings)
      .filter(([name, { type }]) => type.default === undefined && isEmpty(type, values[name]))
      .map(([name]) => name);
  }

  /** For administrators. It says which secrets are stored, but not what they are. */
  describe(plugin: WithSettings) {
    const { settings } = plugin;
    const values = this.valuesFor(plugin);
    const secrets = Object.keys(settings).filter((name) => settings[name]!.isSecret);
    const inEntries = Object.entries(settings).flatMap(([name, { secretFields = [] }]) =>
      secretFields.map((field) => ({ name, field })),
    );
    const storedInEntries: string[] = [];
    for (const { name, field } of inEntries) {
      const entries = (values[name] ?? {}) as Entries;
      values[name] = Object.fromEntries(
        Object.entries(entries).map(([entry, { [field]: secret, ...others }]) => {
          if (secret) storedInEntries.push(secretName(name, entry, field));
          return [entry, others];
        }),
      );
    }
    return {
      fields: Object.fromEntries(Object.entries(settings).map(([name, { type }]) => [name, type as unknown as Json])),
      values: Object.fromEntries(Object.entries(values).filter(([name]) => !secrets.includes(name))),
      // Such as "token", and "servers.key" for a field that each entry has.
      secrets: [...secrets, ...inEntries.map(({ name, field }) => `${name}.${field}`)],
      stored: [...secrets.filter((name) => (values[name] ?? "") !== ""), ...storedInEntries],
      missing: this.missingFor(plugin),
    };
  }

  /** Changes some settings and keeps the others. Nothing is changed if one of them is refused. */
  change({ id, settings }: WithSettings, values: Record<string, unknown>, clear: string[]): void {
    const all = this.#read();
    const stored: Stored = { values: { ...all[id]?.values }, secrets: { ...all[id]?.secrets } };
    const find = (name: string): Setting => {
      const setting = own(settings, name) as Setting | undefined;
      if (!setting) throw new MixionError("invalid_value", `There is no setting "${name}"`);
      return setting;
    };
    const forget = (isGone: (secret: string) => boolean) => {
      for (const secret of Object.keys(stored.secrets)) if (isGone(secret)) delete stored.secrets[secret];
    };
    for (const name of clear) {
      const [setting = "", entry, field] = name.split(".");
      const isInEntry = entry !== undefined && find(setting).secretFields?.includes(field ?? "");
      if (!isInEntry) {
        find(name);
        delete stored.values[name];
      }
      forget((secret) => secret === name || secret.startsWith(`${name}.`));
    }
    for (const [name, value] of Object.entries(values)) {
      const { type, isSecret, secretFields } = find(name);
      const problem = checkValue(type, value);
      if (problem) {
        const at = [name, problem.path].filter(Boolean).join(".");
        throw new MixionError("invalid_value", `${type.label ?? at} ${problem.message}`);
      }
      if (isSecret) stored.secrets[name] = value as string;
      else if (!secretFields) stored.values[name] = value as Json;
      else {
        const entries = Object.entries(value as Entries);
        const wrong = entries.find(([entry]) => !ENTRY.test(entry));
        if (wrong) throw new MixionError("invalid_value", `"${wrong[0]}" must be letters, digits, _ and -`);
        // A secret that is not given is kept, and goes when its entry does.
        const kept = entries.map(([entry]) => `${name}.${entry}.`);
        forget((secret) => secret.startsWith(`${name}.`) && !kept.some((start) => secret.startsWith(start)));
        stored.values[name] = Object.fromEntries(
          entries.map(([entry, fields]) => {
            for (const field of secretFields) {
              if (fields[field]) stored.secrets[secretName(name, entry, field)] = fields[field] as string;
            }
            return [entry, Object.fromEntries(Object.entries(fields).filter(([field]) => !secretFields.includes(field)))];
          }),
        );
      }
    }
    this.#write({ ...all, [id]: stored });
  }

  /**
   * Uses what has been found where nothing has been filled in, if there is only one choice. Of
   * entries in a map, there can be several, and all are used.
   * Returns whether something was changed.
   */
  fillIn(plugin: WithSettings, found: Found): boolean {
    const stored = this.#read()[plugin.id]?.values ?? {};
    const missing = this.missingFor(plugin);
    const values: Record<string, Json> = {};
    for (const [name, choices] of Object.entries(found)) {
      const { type } = plugin.settings[name]!;
      const isNew = own(stored, name) === undefined;
      const good = choices.filter(({ warning }) => !warning);
      if (type.type === "map") {
        // Somebody who has removed them all does not want them back.
        if (isNew && good.length > 0) values[name] = Object.assign({}, ...good.map(({ value }) => value));
        continue;
      }
      const [choice, ...others] = good;
      if (!(isNew || missing.includes(name)) || !choice || others.length > 0 || isEqual(choice.value, type.default)) continue;
      values[name] = choice.value;
    }
    if (Object.keys(values).length === 0) return false;
    this.change(plugin, values, []);
    return true;
  }

  #read(): Record<string, Stored> {
    try {
      return JSON.parse(readFileSync(this.#file, "utf8"));
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return {};
      throw new Error(`${this.#file} cannot be read: ${(error as Error).message}`);
    }
  }

  #write(all: Record<string, Stored>): void {
    mkdirSync(dirname(this.#file), { recursive: true });
    const file = `${this.#file}.new`;
    // Only for this user, where the system knows such a thing.
    writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);
    renameSync(file, this.#file); // Never leaves half a file behind.
  }
}
