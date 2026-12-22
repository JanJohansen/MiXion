// One entity of Home Assistant as an object in MiXion.

import { isEqual, type Json, MixionError } from "@mixion/core";
import type { Hub, Moment, OwnedObject, Period } from "@mixion/sdk";
import { Pictures, type TakePicture } from "./camera";
import { type Command, isAvailable, isSame, type Kind, type Values } from "./kinds";
import type { EntityState } from "./states";

export interface EntityOptions {
  hub: Hub;
  /** In Home Assistant, such as "light.kitchen". */
  id: string;
  kind: Kind;
  labels: Record<string, string>;
  /** Asks Home Assistant to do something, and resolves when it has been done. */
  send(command: Command): Promise<void>;
  /** What Home Assistant has kept of it, oldest first. The first one is what it was at `from`. */
  past(from: number, to: number): Promise<PastState[]>;
  /** Gets one picture, if it is a camera. */
  take: TakePicture;
  log(text: string): void;
  /** How long a device may take to tell that it did what it was asked to. */
  confirmMs?: number;
}

/** What an entity was from a time on. */
export type PastState = EntityState & { time: number };

const CONFIRM_MS = 10_000;
/** What Home Assistant keeps, unless something else is set up there. */
const KEPT_MS = 10 * 24 * 3_600_000;
/** Several values often change together. */
const SETTLE_MS = 250;
/** Some buttons are only there while they are pressed, so this is not something old. */
const RECENT_MS = 10_000;

export class Entity {
  #kind: Kind;
  readonly #options: EntityOptions;
  #object: OwnedObject | null = null;
  #pictures: Pictures | null = null;
  /** The inputs that the type has, with their defaults. */
  readonly #ins = new Map<string, Json>();
  #state: EntityState;
  /** What Home Assistant says and what a lamp that is off remembers, or null if it cannot be reached. */
  #actual: Values;
  #isLive = true;
  /** When something last happened, for kinds with events. */
  #lastTime: number | null = null;
  /** What has been asked for here, and not been sent yet. */
  #wanted: Values = {};
  /** What has been sent, but not been confirmed yet. */
  #expected: Values = {};
  /** Inputs that are being set here, to show what is the case. These are not wishes. */
  readonly #reflecting = new Map<string, Json>();
  #isSending = false;
  #settleTimer: ReturnType<typeof setTimeout> | undefined;
  #toggling: Promise<void> = Promise.resolve();

  /** Resolves when others can see the object. */
  static async share(options: EntityOptions, state: EntityState): Promise<Entity> {
    const entity = new Entity(options, state);
    await entity.#share();
    return entity;
  }

  private constructor(options: EntityOptions, state: EntityState) {
    this.#options = options;
    this.#kind = options.kind;
    this.#state = state;
    this.#isLive = isAvailable(state);
    this.#actual = this.#isLive ? this.#kind.read(state) : {};
    this.#noteTime();
  }

  get type(): string {
    return this.#kind.type;
  }

  /** Null if Home Assistant cannot be asked any more. The kind can have another unit than before. */
  update(state: EntityState | null, kind = this.#kind, labels = this.#options.labels): void {
    this.#kind = kind;
    if (state) this.#rename(String(state.attributes.friendly_name ?? this.#options.id), labels);
    const wasLive = this.#isLive;
    if (state) this.#state = state;
    this.#isLive = state !== null && isAvailable(state);
    this.#pictures?.setLive(this.#isLive);
    if (this.#isLive) this.#actual = this.#read(state!);
    else {
      // Nothing is done later, when nobody expects it any more.
      this.#wanted = {};
      this.#expected = {};
    }
    for (const [port, value] of Object.entries(this.#expected)) {
      if (isSame(port, value, this.#actual[port])) delete this.#expected[port];
    }
    this.#show();
    this.#settleSoon();
    if (this.#noteTime()) this.#tellEvents(wasLive);
  }

  /** People rename things to find them, so it must be seen at once. */
  #rename(name: string, labels: Record<string, string>): void {
    const { name: before, labels: labelsBefore } = this.#object!;
    if (name === before && isEqual(labels, labelsBefore)) return;
    this.#options.labels = labels;
    this.#object!.rename({ name, labels }).catch(({ message }: Error) => this.#options.log(`${name}: ${message}`));
  }

  async remove(): Promise<void> {
    clearTimeout(this.#settleTimer);
    this.#isLive = false;
    this.#pictures?.stop();
    await this.#object?.remove();
  }

  async #share(): Promise<void> {
    const { hub, id, kind, labels } = this.#options;
    const actual = this.#actual;
    const type = await hub.describe(kind.type);
    for (const [port, { default: value = null }] of Object.entries(type.ins)) this.#ins.set(port, value);
    // The inputs ask for what is the case already, so nothing changes because of a start.
    const ins = Object.fromEntries([...this.#ins].map(([port, value]) => [port, actual[port] ?? value]));
    const name = String(this.#state.attributes.friendly_name ?? id);
    const object = (await hub.share(kind.type, {
      ...{ key: id, name, labels, ins, outs: this.#told(actual, this.#state) },
      history: (port, period) => this.#past(port, period),
    })) as OwnedObject;
    this.#object = object;
    if (kind.hasPictures) {
      this.#pictures = new Pictures(object.outs.video, (problem) => object.outs.error!.set(problem), this.#options.take);
      this.#pictures.setLive(this.#isLive);
    }
    for (const port of this.#ins.keys()) {
      object.ins[port]!.onChange((value, { by, source }) => {
        const isOurs = by.client === hub.uid && !source && isEqual(this.#reflecting.get(port), value);
        if (!isOurs) this.#want(port, value);
      });
    }
    if (Object.hasOwn(type.calls, "toggle")) object.calls.toggle!.handle(() => this.#toggle());
    for (const call of Object.keys(type.calls)) {
      if (call === "toggle") continue;
      object.calls[call]!.handle(async () => {
        const command = this.#kind.calls?.[call];
        if (!command) throw new MixionError("not_implemented", `${name} cannot do this`);
        await this.#send(command(this.#state));
      });
    }
    this.#show();
  }

  // --- History ---

  async #past(port: string, { from, to, last }: Period): Promise<Moment[] | undefined> {
    const [kind, name = ""] = port.split(".");
    if (kind !== "outs" || this.#kind.hasPictures || !Object.hasOwn(this.#kind.read(this.#state), name)) return undefined;
    const states = await this.#options.past(from ?? to - (last === 1 ? 1 : KEPT_MS), to);
    const moments: Moment[] = [];
    let before: Json | undefined;
    states.forEach((state, index) => {
      if (!isAvailable(state)) {
        moments.push({ gap: true, from: state.time, to: states[index + 1]?.time ?? to });
        before = undefined;
        return;
      }
      const value = this.#told(this.#kind.read(state), state)[name] ?? null;
      // Something else about the entity has changed.
      if (before !== undefined && isEqual(value, before)) return;
      moments.push({ time: state.time, value });
      before = value;
    });
    return moments;
  }

  // --- Events ---

  /** Returns true if something has happened since the last time. */
  #noteTime(): boolean {
    if (!this.#kind.events || !this.#isLive) return false;
    const time = this.#actual.time as number | null;
    if (time === null || time === this.#lastTime) return false;
    this.#lastTime = time;
    return true;
  }

  #tellEvents(wasLive: boolean): void {
    // A press from a time without a connection must not switch a lamp on minutes later.
    if (!wasLive && Date.now() - this.#lastTime! > RECENT_MS) return;
    for (const { event, data = {} } of this.#kind.events!(this.#state)) this.#object!.events[event]!.emit(data);
  }

  #read(state: EntityState): Values {
    const values = this.#kind.read(state);
    if (state.state !== "off") return values;
    for (const port of this.#kind.keepsWhenOff ?? []) {
      if (Object.hasOwn(values, port)) values[port] ??= this.#actual[port] ?? null;
    }
    return values;
  }

  /** What the outputs tell. A lamp that is off gives no light, though it remembers its brightness. */
  #told(values: Values, { state }: EntityState): Values {
    return state === "off" ? { ...values, ...this.#kind.tellsWhenOff } : values;
  }

  #show(): void {
    const { outs } = this.#object ?? {};
    if (!outs) return;
    const told = this.#told(this.#actual, this.#state);
    const names = this.#isLive ? Object.keys(told) : Object.keys(this.#kind.read(this.#state));
    for (const name of names) {
      const out = outs[name]!;
      if (this.#isLive) out.set(told[name] ?? null);
      else out.set(out.value, { stale: true });
    }
  }

  // --- What others want ---

  #want(port: string, value: Json): void {
    if (value === null) return;
    if (!this.#isLive) return this.#options.log(`${this.#options.id} cannot be reached, so ${port} is not changed`);
    this.#wanted[port] = value;
    // A lamp is either white or has a colour, and the last wish counts.
    if (port === "color") delete this.#wanted.colorTemperature;
    if (port === "colorTemperature") delete this.#wanted.color;
    void this.#work();
  }

  /** Sends one command at a time, and afterwards only the newest values. */
  async #work(): Promise<void> {
    if (this.#isSending) return;
    this.#isSending = true;
    try {
      while (this.#isLive) {
        for (const [port, value] of Object.entries(this.#wanted)) {
          if (isSame(port, value, this.#soon(port))) delete this.#wanted[port];
        }
        const wanted = { ...this.#wanted };
        if (Object.keys(wanted).length === 0) break;
        const { commands, later = [] } = this.#kind.plan!(wanted, this.#state, this.#soon("on") === true);
        if (commands.length === 0) break;
        for (const port of Object.keys(wanted)) {
          if (later.includes(port)) continue;
          delete this.#wanted[port];
          this.#expected[port] = wanted[port]!;
        }
        for (const command of commands) {
          await this.#send(command).catch((error: Error) => {
            this.#options.log(`${this.#options.id} could not be changed: ${error.message}`);
            this.#expected = {};
          });
        }
      }
    } finally {
      this.#isSending = false;
      this.#settleSoon();
    }
  }

  /** What it is, or will be when the commands that have been sent are done. */
  #soon(port: string): Json | undefined {
    return this.#expected[port] ?? this.#actual[port];
  }

  async #send(command: Command): Promise<void> {
    if (!this.#isLive) throw new MixionError("offline", `${this.#options.id} cannot be reached at the moment`);
    await this.#options.send(command);
  }

  /** Two that come together must not both see the lamp as off. */
  #toggle(): Promise<void> {
    const result = this.#toggling.then(async () => {
      if (!this.#isLive) throw new MixionError("offline", `${this.#options.id} cannot be reached at the moment`);
      const on = this.#soon("on") !== true;
      // Through the hub, like everyone else does, so that others can see what was asked for.
      await this.#object!.ins.on!.set(on);
      // The input may have had this value already, if it was just changed at the wall.
      if (this.#wanted.on === undefined) this.#want("on", on);
    });
    this.#toggling = result.catch(() => {});
    return result;
  }

  // --- What is the case ---

  /**
   * A lamp can also be changed at the wall or in Home Assistant, or refuse to change. The inputs
   * must not go on asking for something else then, since nothing would happen when somebody
   * asks for the same again.
   */
  #settleSoon(): void {
    clearTimeout(this.#settleTimer);
    const isWaiting = Object.keys(this.#expected).length > 0;
    const wait = isWaiting ? (this.#options.confirmMs ?? CONFIRM_MS) : SETTLE_MS;
    this.#settleTimer = setTimeout(() => void this.#settle(), wait);
  }

  async #settle(): Promise<void> {
    if (!this.#isLive || this.#isSending || this.#kind.isMoving?.(this.#state)) return;
    this.#expected = {};
    for (const [port, whenUnknown] of this.#ins) {
      const held = this.#wanted[port];
      // Brightness that was set while the lamp was off waits until it is turned on.
      if (held !== undefined && this.#actual.on !== true) continue;
      delete this.#wanted[port];
      const { ins } = this.#object!;
      const actual = this.#actual[port] ?? whenUnknown;
      if (isEqual(ins[port]!.value, actual) || isSame(port, ins[port]!.value as Json, actual)) continue;
      this.#reflecting.set(port, actual);
      // An input with an exclusive link refuses this, and then keeps what the link says.
      await ins[port]!.set(actual).catch(() => {});
      this.#reflecting.delete(port);
    }
  }
}
