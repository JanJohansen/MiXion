// What an identity may do (DESIGN 12.3). Permissions are lists of type names:
//
//   "Lamp"              every version of the type, and the types that extend it
//   "Lamp@1"            one version
//   "homeassistant.*"   every type with this prefix
//   "*"                 everything, except the types that need `admin` or `code`

import { MixionError } from "./errors";
import type { Identity } from "./protocol";
import type { TypeId } from "./types";
import { isPlainObject } from "./util";

export const ACTIONS = ["share", "read", "control", "edit", "create", "act"] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * `control` is to use something, and `edit` to change what it is. `act` is to do any of this for
 * somebody who has asked for it, and who may do it.
 */
export interface Permissions extends Record<Action, string[]> {
  /** May answer history requests for the ports of other devices. */
  record: boolean;
  /** May see and change the code of function blocks and scripts. */
  code: boolean;
  /** May let programs change files and run commands on the machine. */
  system: boolean;
  /** May approve devices and plugins, and change permissions. Includes `code` and `system`. */
  admin: boolean;
}

/** The permissions that are not about types. */
export const FLAGS = ["record", "code", "system", "admin"] as const;
export type Flag = (typeof FLAGS)[number];

/** What a program asks for. Anything can be left out. */
export type Wants = Partial<Permissions>;

export const NOTHING: Permissions = {
  share: [],
  read: [],
  control: [],
  edit: [],
  create: [],
  act: [],
  record: false,
  code: false,
  system: false,
  admin: false,
};
export const EVERYTHING: Permissions = {
  share: ["*"],
  read: ["*"],
  control: ["*"],
  edit: ["*"],
  create: ["*"],
  act: ["*"],
  record: true,
  code: true,
  system: true,
  admin: true,
};

/** Named sets of permissions, for people (DESIGN 12.4). Only the permissions count, and not the name. */
export const PROFILES = {
  // The two nodes for speech let somebody talk with an agent (DESIGN 14.11).
  user: { ...NOTHING, read: ["*"], control: ["*"], create: ["SpeechToText", "TextToSpeech"] },
  developer: { ...NOTHING, read: ["*"], control: ["*"], edit: ["*"], create: ["*"], code: true },
  administrator: { ...EVERYTHING, act: [] },
} as const satisfies Record<string, Permissions>;

/** Objects of these types need this permission, whatever the lists say. */
const GUARDED_TYPES: ReadonlyMap<string, "admin" | "code"> = new Map([
  ["Devices", "admin"],
  ["Plugins", "admin"],
  ["Network", "admin"],
  ["Functions", "code"],
]);

/** What the rules need to know about types. */
export interface TypeFacts {
  isA(id: TypeId, ancestor: TypeId): boolean;
  isStandard(id: TypeId): boolean;
}

/** What owners are told about who makes a call, since the hub cannot know what a call leads to. */
export function flagsOf(permissions: Permissions): Flag[] {
  const isIncluded = (flag: Flag) => permissions.admin && (flag === "code" || flag === "system");
  return FLAGS.filter((flag) => permissions[flag] || isIncluded(flag));
}

const nameOf = (id: TypeId) => id.slice(0, id.lastIndexOf("@"));

export function matchesPattern(pattern: string, id: TypeId): boolean {
  if (pattern === "*") return true;
  const name = nameOf(id);
  if (pattern.endsWith(".*")) return name.startsWith(pattern.slice(0, -1));
  return pattern === name || pattern === id;
}

/** True if the identity may do this with objects of a type, given as its lineage. */
export function isPermitted(
  permissions: Permissions,
  action: Action,
  lineage: readonly TypeId[],
  types: TypeFacts,
): boolean {
  const guards = lineage.flatMap((id) => GUARDED_TYPES.get(nameOf(id)) ?? []);
  if (guards.length > 0) {
    // A program that shares one does not need it, but "*" is not enough.
    const isNamed = action === "share" && permissions.share.includes(nameOf(lineage[0]!));
    return permissions.admin || isNamed || guards.every((flag) => permissions[flag]);
  }
  if (action === "share") return missingToShare(permissions, lineage, types).length === 0;
  const patterns = permissions[action];
  if (patterns.includes("*")) return true;
  const permitted = lineage.filter((id) => patterns.some((pattern) => matchesPattern(pattern, id)));
  // With several parents, each of them must be related to something permitted.
  const isRelated = (id: TypeId) => permitted.some((other) => types.isA(id, other) || types.isA(other, id));
  return permitted.length > 0 && lineage.every(isRelated);
}

/**
 * The types that must also be permitted before objects with this lineage can be shared.
 *
 * Sharing is stricter than the rest, since anybody can define a type. If "acme.*" were enough
 * for an acme.Thing that extends DoorLock, its device would be found as a door lock. Each parent
 * must therefore be permitted too, unless it comes with a standard type that nobody can change.
 */
export function missingToShare(
  permissions: Permissions,
  lineage: readonly TypeId[],
  types: TypeFacts,
): string[] {
  const isCoveredBy = (id: TypeId, others: readonly TypeId[]) =>
    others.some((other) => types.isA(id, other) || (types.isStandard(other) && types.isA(other, id)));
  const permitted = lineage.filter((id) =>
    permissions.share.some((pattern) => matchesPattern(pattern, id)),
  );
  const missing = lineage.filter((id) => !isCoveredBy(id, permitted));
  // "Lamp" is enough to ask for, since Switchable comes with it.
  const comesWithAnother = (id: TypeId) =>
    missing.some((other) => other !== id && types.isStandard(other) && types.isA(other, id));
  return missing.filter((id) => !comesWithAnother(id)).map(nameOf);
}

/** Reads permissions from another machine or a file. What is left out is not permitted. */
export function parsePermissions(given: unknown): Permissions {
  const fail = (path: string, message: string): never => {
    throw new MixionError("invalid_value", "The permissions are not valid", [{ path, message }]);
  };
  if (!isPlainObject(given)) return fail("", "must be an object");
  const result = { ...NOTHING };
  for (const action of ACTIONS) {
    const patterns = given[action] ?? [];
    const isList = Array.isArray(patterns) && patterns.length <= 200;
    if (!isList || !patterns.every((item) => typeof item === "string" && PATTERN.test(item))) {
      fail(action, 'must be a list of type names, such as "Lamp" or "acme.*"');
    }
    result[action] = [...new Set(patterns as string[])];
  }
  for (const flag of FLAGS) {
    const value = given[flag] ?? false;
    if (typeof value !== "boolean") fail(flag, "must be true or false");
    result[flag] = value as boolean;
  }
  return result;
}

const PATTERN = /^(\*|[A-Za-z][\w.-]{0,199}(@\d+|\.\*)?)$/;

/** Everything that either of them permits. */
export function joinPermissions(a: Permissions, b: Permissions): Permissions {
  const join = (action: Action) => [...new Set([...a[action], ...b[action]])];
  return {
    share: join("share"),
    read: join("read"),
    control: join("control"),
    edit: join("edit"),
    create: join("create"),
    act: join("act"),
    record: a.record || b.record,
    code: a.code || b.code,
    system: a.system || b.system,
    admin: a.admin || b.admin,
  };
}

/** Permissions as they were stored, perhaps by an older version. `edit` was a part of `control` then. */
export function completePermissions(stored: Wants = {}): Permissions {
  return { ...NOTHING, edit: stored.control ?? [], ...stored };
}

/** What `wanted` has that `given` does not mention. It compares texts, and not their meaning. */
export function permissionsBeyond(wanted: Permissions, given: Permissions): Permissions {
  const rest = (action: Action) =>
    given[action].includes("*") ? [] : wanted[action].filter((item) => !given[action].includes(item));
  return {
    share: rest("share"),
    read: rest("read"),
    control: rest("control"),
    edit: rest("edit"),
    create: rest("create"),
    act: rest("act"),
    record: wanted.record && !given.record,
    code: wanted.code && !given.code && !given.admin,
    system: wanted.system && !given.system && !given.admin,
    admin: wanted.admin && !given.admin,
  };
}

export function isNothing(permissions: Permissions): boolean {
  return ACTIONS.every((action) => permissions[action].length === 0) && !FLAGS.some((flag) => permissions[flag]);
}

/** Something that the log should tell about (DESIGN 13.5). */
export interface AuditEntry {
  by: Identity;
  /** The device that did it for them, if they asked it to. */
  through?: Identity;
  action: string;
  /** An object, a port, a link or a device. */
  target: string;
  detail?: string;
}
