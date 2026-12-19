// Decides who may use the hub (DESIGN 12). A device proves its uid with a key. Without one it
// waits, until somebody with the permission `admin` has compared its code and approved it.

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  type Broker,
  EVERYTHING,
  type Gate,
  type Identity,
  isNothing,
  joinPermissions,
  MixionError,
  NOTHING,
  type Permissions,
  permissionsBeyond,
  PROFILES,
  randomId,
  type Session,
} from "@mixion/core";
import type { Store } from "./store";

export const HUB_UID = "hub";

/** More than this from one address, or in all, is refused, so that the list stays usable. */
const MAX_WAITING_PER_ADDRESS = 10;
const MAX_WAITING = 100;
const REFUSED_MS = 60 * 60 * 1000;
const MAX_SETUP_ATTEMPTS = 10;
/** Without letters and digits that look alike. */
const SETUP_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export interface StoredDevice {
  uid: string;
  name: string;
  /** SHA-256. That is enough for a random key of 256 bits, unlike for a password. */
  keyHash: string;
  permissions: Permissions;
  /** What an administrator has already answered, also with no. It is not asked about again. */
  answered: Permissions;
  approved: number;
  seen: number;
}

/** An agent with permissions of its own, whoever asks it. */
export interface StoredAgent {
  /** The id of the object. */
  id: string;
  permissions: Permissions;
  time: number;
}

export interface TrustedDevice {
  uid: string;
  key: string;
  permissions: Permissions;
}

export interface Request {
  id: string;
  session: Session;
  /** "more": an approved device that wants more than it has. */
  reason: "new" | "no key" | "more";
  code: string;
  wants: Permissions;
  time: number;
  /** Refused, and therefore not listed. */
  isHidden: boolean;
}

export interface DevicesOptions {
  store: Store;
  /** Programs that were started together with the hub, and have their key from there. */
  trusted?: TrustedDevice[];
  /** Give a setup code, even if there is an administrator already. */
  setup?: boolean;
  onSetupCode?: (code: string) => void;
}

export class Devices implements Gate {
  broker!: Broker;
  onChange = (): void => {};
  readonly #store: Store;
  readonly #devices: Map<string, StoredDevice>;
  readonly #trusted: Map<string, TrustedDevice>;
  readonly #agents: Map<string, StoredAgent>;
  readonly #requests = new Map<string, Request>();
  readonly #refused = new Map<string, number>();
  readonly #onSetupCode: (code: string) => void;
  #setupCode: string | null = null;
  #failedSetups = 0;

  constructor({ store, trusted = [], setup = false, onSetupCode = () => {} }: DevicesOptions) {
    this.#store = store;
    this.#devices = new Map(store.loadDevices().map((device) => [device.uid, device]));
    this.#trusted = new Map(trusted.map((device) => [device.uid, device]));
    this.#agents = new Map(store.loadAgents().map((agent) => [agent.id, agent]));
    this.#onSetupCode = onSetupCode;
    if (setup || !this.#hasAdmin()) this.#newSetupCode();
  }

  // --- For the broker ---

  enter(session: Session, { key, wants }: { key: string | undefined; wants: Permissions }): void {
    const { uid } = session;
    const trusted = this.#trusted.get(uid);
    if (uid === HUB_UID || trusted) {
      if (trusted && key && isSame(hash(key), hash(trusted.key))) return session.admit({ device: uid });
      throw new MixionError("denied", `The uid "${uid}" is reserved`);
    }

    const device = this.#devices.get(uid);
    if (device && key && isSame(hash(key), device.keyHash)) {
      this.#update(device, { name: session.name, seen: Date.now() });
      session.admit({ device: uid });
      const more = permissionsBeyond(wants, joinPermissions(device.permissions, device.answered));
      if (!isNothing(more)) this.#request(session, "more", "", more);
      return this.onChange();
    }

    const { address } = session.connection;
    const waiting = [...this.#requests.values()].filter(({ reason }) => reason !== "more");
    const isFromThere = (request: Request) => request.session.connection.address === address;
    if (waiting.length >= MAX_WAITING || waiting.filter(isFromThere).length >= MAX_WAITING_PER_ADDRESS) {
      throw new MixionError("denied", "Too many devices are waiting for approval");
    }
    const code = String(randomInt(1_000_000)).padStart(6, "0").replace(/^.../, "$& ");
    const request = this.#request(session, device ? "no key" : "new", code, wants);
    request.isHidden = Date.now() - (this.#refused.get(uid) ?? -Infinity) < REFUSED_MS;
    session.wait(code, this.#setupCode !== null);
    this.onChange();
  }

  leave(session: Session): void {
    for (const [id, request] of this.#requests) if (request.session === session) this.#requests.delete(id);
    const device = this.#devices.get(session.uid);
    if (device && session.isAdmitted) this.#update(device, { seen: Date.now() });
    this.onChange();
  }

  setUp(session: Session, code: string): void {
    if (!this.#setupCode) throw new MixionError("denied", "The hub has an administrator already");
    const plain = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!isSame(hash(plain(code)), hash(plain(this.#setupCode)))) {
      if (++this.#failedSetups >= MAX_SETUP_ATTEMPTS) this.#newSetupCode();
      throw new MixionError("denied", "The setup code is not right");
    }
    this.#setupCode = null;
    const key = this.#enrol(session.uid, session.name, PROFILES.administrator);
    this.broker.audit({ device: session.uid }, "set up", session.uid, session.name);
    this.#letIn(session, key);
  }

  permissionsOf({ device, agent }: Identity): Permissions {
    // One that has none of its own any more must not get those of the person instead.
    if (agent) return this.#agents.get(agent)?.permissions ?? NOTHING;
    if (device === HUB_UID) return EVERYTHING;
    return (this.#trusted.get(device) ?? this.#devices.get(device))?.permissions ?? NOTHING;
  }

  ask(session: Session, types: string[]): "awaiting_approval" | "denied" {
    const device = this.#devices.get(session.uid);
    if (!device) return "denied";
    const wants = permissionsBeyond({ ...NOTHING, share: types }, device.answered);
    if (wants.share.length === 0) return "denied";
    this.#request(session, "more", "", wants);
    this.onChange();
    return "awaiting_approval";
  }

  isAgent(object: string): boolean {
    return this.#agents.has(object);
  }

  mandatesChanged(): void {
    this.onChange();
  }

  forget(object: string): void {
    if (this.#agents.has(object)) this.#endAgent(object);
  }

  // --- For administrators ---

  agents(): StoredAgent[] {
    return [...this.#agents.values()];
  }

  /** Some things are never for agents, since a text from a device can fool a model. */
  setAgent(by: Identity, id: string, { read, control, edit, create, code, system, admin }: Permissions): void {
    if (admin) throw new MixionError("denied", "An agent cannot have the permission `admin`");
    const agent = { id, permissions: { ...NOTHING, read, control, edit, create, code, system }, time: Date.now() };
    this.#agents.set(id, agent);
    this.#store.saveAgent(agent);
    this.broker.audit(by, "change permissions", id);
    this.broker.permissionsChanged(id);
    this.onChange();
  }

  resetAgent(by: Identity, id: string): void {
    if (!this.#agents.has(id)) throw new MixionError("not_found", `${id} has no permissions of its own`);
    this.broker.audit(by, "remove permissions", id);
    this.#endAgent(id);
  }

  #endAgent(id: string): void {
    this.#agents.delete(id);
    this.#store.deleteAgent(id);
    this.broker.permissionsChanged(id);
    this.onChange();
  }

  get setupCode(): string | null {
    return this.#setupCode;
  }

  list(): StoredDevice[] {
    return [...this.#devices.values()];
  }

  requests(): Request[] {
    return [...this.#requests.values()].filter(({ isHidden }) => !isHidden);
  }

  approve(by: Identity, id: string, permissions: Permissions): void {
    const request = this.#requests.get(id);
    if (!request) throw new MixionError("not_found", "It is not waiting any more");
    const { session, reason } = request;
    if (reason === "more") {
      this.#requests.delete(id);
      return this.change(by, session.uid, permissions, request.wants);
    }
    this.#requireAnotherAdmin(session.uid, permissions);
    const key = this.#enrol(session.uid, session.name, permissions, request.wants);
    this.broker.audit(by, "approve", session.uid, session.name);
    this.#letIn(session, key);
  }

  refuse(by: Identity, id: string): void {
    const request = this.#requests.get(id);
    if (!request) throw new MixionError("not_found", "It is not waiting any more");
    const { session, reason, wants } = request;
    if (reason === "more") {
      const device = this.#device(session.uid);
      this.#requests.delete(id);
      this.#update(device, { answered: joinPermissions(device.answered, wants) });
    } else {
      // It stays connected, or it would only come back at once.
      request.isHidden = true;
      this.#refused.set(session.uid, Date.now());
    }
    this.broker.audit(by, "refuse", session.uid, session.name);
    this.onChange();
  }

  change(by: Identity, uid: string, permissions: Permissions, asked = NOTHING): void {
    const device = this.#device(uid);
    this.#requireAnotherAdmin(uid, permissions);
    const answered = [device.permissions, permissions, asked].reduce(joinPermissions, device.answered);
    this.#update(device, { permissions, answered });
    this.broker.audit(by, "change permissions", uid, device.name);
    this.broker.permissionsChanged(uid);
    this.onChange();
  }

  remove(by: Identity, uid: string): void {
    const { name } = this.#device(uid);
    this.#requireAnotherAdmin(uid, NOTHING);
    this.#devices.delete(uid);
    this.#store.deleteDevice(uid);
    this.broker.audit(by, "remove device", uid, name);
    this.broker.permissionsChanged(uid);
    this.broker.disconnect(uid);
    this.onChange();
  }

  /** Approves a device before it has connected, and returns its key. */
  add(by: Identity, uid: string, name: string, permissions: Permissions): string {
    if (uid === HUB_UID || this.#trusted.has(uid)) {
      throw new MixionError("denied", `The uid "${uid}" is reserved`);
    }
    this.#requireAnotherAdmin(uid, permissions);
    const key = this.#enrol(uid, name, permissions);
    this.broker.audit(by, "add device", uid, name);
    this.broker.disconnect(uid);
    this.broker.permissionsChanged(uid);
    this.onChange();
    return key;
  }

  newKey(by: Identity, uid: string): string {
    const device = this.#device(uid);
    const key = randomBytes(32).toString("base64url");
    this.#update(device, { keyHash: hash(key) });
    this.broker.audit(by, "new key", uid, device.name);
    this.broker.disconnect(uid);
    this.onChange();
    return key;
  }

  // --- Helpers ---

  #letIn(session: Session, key: string): void {
    for (const [id, request] of this.#requests) if (request.session === session) this.#requests.delete(id);
    this.#refused.delete(session.uid);
    // A connection with the old key may be somebody else.
    this.broker.disconnect(session.uid);
    session.admit({ device: session.uid }, key);
    this.broker.permissionsChanged(session.uid);
    this.onChange();
  }

  /** Keeps a device with a new key, which is returned and not kept. */
  #enrol(uid: string, name: string, permissions: Permissions, asked = NOTHING): string {
    const key = randomBytes(32).toString("base64url");
    const before = this.#devices.get(uid);
    const answered = [permissions, asked].reduce(joinPermissions, before?.answered ?? NOTHING);
    const now = Date.now();
    const device = { uid, name, keyHash: hash(key), permissions, answered, approved: now, seen: now };
    this.#devices.set(uid, device);
    this.#store.saveDevice(device);
    return key;
  }

  #update(device: StoredDevice, changes: Partial<StoredDevice>): void {
    Object.assign(device, changes);
    this.#store.saveDevice(device);
  }

  #device(uid: string): StoredDevice {
    const device = this.#devices.get(uid);
    if (!device) throw new MixionError("not_found", `There is no approved device ${uid}`);
    return device;
  }

  /** One request for each session, so a program that asks often fills only one line. */
  #request(session: Session, reason: Request["reason"], code: string, wants: Permissions): Request {
    const existing = [...this.#requests.values()].find((request) => request.session === session);
    if (existing) {
      existing.wants = joinPermissions(existing.wants, wants);
      return existing;
    }
    const request = { id: randomId(), session, reason, code, wants, time: Date.now(), isHidden: false };
    this.#requests.set(request.id, request);
    return request;
  }

  #hasAdmin(): boolean {
    return this.list().some(({ permissions }) => permissions.admin);
  }

  /** Otherwise nobody could approve anything any more. */
  #requireAnotherAdmin(uid: string, permissions: Permissions): void {
    if (permissions.admin || !this.#devices.get(uid)?.permissions.admin) return;
    if (this.list().some((device) => device.uid !== uid && device.permissions.admin)) return;
    throw new MixionError("denied", `${uid} is the only device that can approve others`);
  }

  #newSetupCode(): void {
    const letters = Array.from({ length: 8 }, () => SETUP_LETTERS[randomInt(SETUP_LETTERS.length)]);
    this.#setupCode = `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`;
    this.#failedSetups = 0;
    this.#onSetupCode(this.#setupCode);
  }
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function isSame(a: string, b: string): boolean {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
