// A pretended home with the real flow server, where a model can make flows, and a check can see what
// they do. Nothing leaves this process.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFlowServer, type FlowServer } from "../../apps/flow/server/server";
import type { FlowContent } from "../../apps/flow/shared/flow";
import logic from "../../node-types/logic";
import math from "../../node-types/math";
import time from "../../node-types/time";
import { type AgentTool, type Allow, House, type Rules } from "../../packages/agent/src";
import type { WrittenCode } from "../../packages/agent/src/program";
import { Broker, type Json } from "../../packages/core/src";
import { createHub, type Hub, type OwnedObject } from "../../packages/sdk/src";
import { PretendedClock } from "./clock";

/** A Wednesday, in the time zone of this machine. */
const NOON = () => new Date(2026, 0, 14, 12, 0);
/** It may use everything, so that a check tells about the model and not about permissions. */
export const RULES: Rules = { all: { access: "use" } };

const number = (unit: string) => ({ type: "number", unit }) as const;
const TYPES = [
  { name: "acme.Motion", description: "Notices movement", outs: { motion: "boolean" } },
  { name: "acme.Button", description: "A button on the wall", events: { pressed: { description: "Somebody has pressed it" } } },
  { name: "acme.Humidity", description: "Measures humidity", outs: { humidity: number("%") } },
  { name: "acme.LightSensor", description: "Measures how light it is", outs: { light: number("lx") } },
  { name: "acme.Window", description: "Knows if a window is open", outs: { open: "boolean" } },
  { name: "acme.Plug", description: "Measures what is connected to it", outs: { power: number("W") } },
  { name: "acme.Display", description: "Shows a text", ins: { text: "string" } },
] as const;

/** By key: the type, the name, the room, and the values from the start. */
type Devices = Record<string, [type: string, name: string, room: string, values: Record<string, Json>]>;
const DEVICES: Devices = {
  "hall-motion": ["acme.Motion", "Motion in the hall", "Hall", { motion: false }],
  "kitchen-motion": ["acme.Motion", "Motion in the kitchen", "Kitchen", { motion: false }],
  "bed-button": ["acme.Button", "Button by the bed", "Bedroom", {}],
  "door-button": ["acme.Button", "Button at the front door", "Hall", {}],
  "bedroom-temperature": ["TemperatureSensor", "Bedroom temperature", "Bedroom", { temperature: 20 }],
  "outdoor-temperature": ["TemperatureSensor", "Outdoor temperature", "Outside", { temperature: 10 }],
  "bathroom-humidity": ["acme.Humidity", "Bathroom humidity", "Bathroom", { humidity: 50 }],
  "outdoor-light": ["acme.LightSensor", "Light outside", "Outside", { light: 400 }],
  "bedroom-window": ["acme.Window", "Bedroom window", "Bedroom", { open: false }],
  "washing-machine": ["acme.Plug", "Washing machine", "Bathroom", { power: 0 }],
  "hall-lamp": ["Lamp", "Hall lamp", "Hall", { on: false, brightness: 100 }],
  "kitchen-lamp": ["Lamp", "Kitchen lamp", "Kitchen", { on: false, brightness: 100 }],
  "living-lamp": ["Lamp", "Living room lamp", "Living room", { on: false, brightness: 100 }],
  "bedroom-lamp": ["Lamp", "Bedroom lamp", "Bedroom", { on: false, brightness: 100 }],
  "porch-lamp": ["Lamp", "Porch lamp", "Outside", { on: false, brightness: 100 }],
  fan: ["Switchable", "Fan", "Bedroom", { on: false }],
  heater: ["Switchable", "Heater in the bedroom", "Bedroom", { on: false }],
  dehumidifier: ["Switchable", "Dehumidifier", "Bathroom", { on: false }],
  display: ["acme.Display", "Kitchen display", "Kitchen", { text: "" }],
};
export const SOMEBODY_HOME = "Somebody is home";

/** What another test needs in the home, besides what flows are made with. */
export interface More {
  types: readonly object[];
  devices: Devices;
  /** Starts other programs. */
  start(connect: (uid: string) => Hub): Promise<void>;
}

export class Home {
  readonly #folder = mkdtempSync(join(tmpdir(), "mixion-flow-models-"));
  readonly #objects = new Map<string, any>();
  /** Which of the values of a device are its inputs and outputs. */
  readonly #ports = new Map<string, { ins: object; outs: object; calls: object }>();
  readonly #state = new Map<string, Json>();
  /** Devices that something has changed since the home started, with the last change. */
  readonly changed = new Map<string, string>();
  /** The code that a person has saved. */
  readonly written: WrittenCode[] = [];
  /** How many times a person has said yes to a deploy. */
  deployed = 0;
  #broker = this.#newBroker();
  #hubs: Hub[] = [];
  #server: FlowServer | null = null;
  #clock: PretendedClock | null = null;
  user!: Hub;

  private constructor(readonly more?: More) {}

  static async start(before?: { name: string; draft: FlowContent }, more?: More): Promise<Home> {
    const home = new Home(more);
    await home.#begin();
    await home.user.object("flow/SharedValues", "SharedValues@1").calls.make({ name: SOMEBODY_HOME, kind: "boolean" });
    if (before) {
      const { flow } = await home.user.object("flow/Flows", "Flows@1").calls.make(before);
      await home.user.object(flow, "Flow@1").calls.deploy();
    }
    home.changed.clear();
    return home;
  }

  #newBroker(stored?: object): Broker {
    return new Broker({ onWarning: () => {}, ...(stored && { stored: stored as never }) });
  }

  #connect(uid: string): Hub {
    const hub = createHub({ broker: this.#broker, uid, onWarning: () => {} });
    this.#hubs.push(hub);
    return hub;
  }

  async #begin(): Promise<void> {
    const devices = this.#connect("home");
    for (const type of [...TYPES, ...(this.more?.types ?? [])]) await devices.defineType({ version: 1, ...type } as never);
    for (const [key, about] of Object.entries({ ...DEVICES, ...this.more?.devices })) await this.#share(devices, key, ...about);
    this.user = this.#connect("user");
    this.#server = await startFlowServer(this.#connect("flow"), { folder: this.#folder, nodeTypes: [...logic, ...math, ...time] });
    await this.more?.start((uid) => this.#connect(uid));
  }

  async #share(hub: Hub, key: string, type: string, name: string, room: string, values: Record<string, Json>): Promise<void> {
    const device = (await hub.share(`${type}@1` as never, { key, name, labels: { room } } as never)) as OwnedObject<any> & Record<string, any>;
    const { ins = {}, outs = {}, calls = {} } = device.definition as Record<string, object>;
    this.#objects.set(key, device);
    this.#ports.set(key, { ins, outs, calls });
    const change = (port: string, value: Json) => {
      this.changed.set(key, `${port} = ${JSON.stringify(value)}`);
      this.#show(key, port, value);
    };
    for (const [port, value] of Object.entries(values)) {
      this.#show(key, port, this.#state.get(`${key}.${port}`) ?? value);
      if (port in ins) (device.ins as any)[port].onChange((value: Json) => value !== null && value !== this.#state.get(`${key}.${port}`) && change(port, value));
    }
    if ("toggle" in calls) (device.calls as any).toggle.handle(() => change("on", !this.#state.get(`${key}.on`)));
  }

  #show(key: string, port: string, value: Json): void {
    this.#state.set(`${key}.${port}`, value);
    if (port in this.#ports.get(key)!.outs) this.#objects.get(key).outs[port].set(value);
  }

  // --- For the model ---

  /** The tools of an agent that may make flows. What it has written is saved, as a person would in Chat. */
  tools(): { tools: AgentTool[]; allow: Allow; house: House } {
    const house = new House(this.#connect("agent"));
    const allow: Allow = async ({ code }) => {
      if (!code) return (this.deployed++, "Yes");
      const { kind, events, calls, ...content } = code;
      const functions = this.user.object("flow/Functions", "Functions@1");
      const { type } = await (kind === "script" ? functions.calls.saveScript({ ...content, events, calls } as never) : functions.calls.save(content as never));
      this.written.push(code);
      return type;
    };
    return { tools: [...house.tools(RULES), ...house.flowAuthor().tools(RULES, "draft")], allow, house };
  }

  async flows(): Promise<{ id: string; name: string; status: string; errors: Record<string, string> }[]> {
    const flows = this.#broker.snapshot().objects.filter(({ type }) => type.startsWith("Flow@"));
    return Promise.all(
      flows.map(async ({ id, name }) => {
        const { outs } = this.user.object(id, "Flow@1");
        return { id, name, status: (await outs.status.get()) ?? "", errors: (await outs.errors.get()) ?? {} };
      }),
    );
  }

  // --- For a check ---

  /** Everything starts again at noon, with what has been saved, and time only passes when a check says so. */
  async beginCheck(): Promise<void> {
    const stored = this.#broker.snapshot();
    const values = Object.fromEntries(stored.objects.map(({ id }) => [id, this.#broker.storedValues(id) ?? {}]));
    this.#end();
    this.#state.clear();
    this.#broker = this.#newBroker(JSON.parse(JSON.stringify({ ...stored, values })));
    this.#clock = new PretendedClock(NOON());
    let isReady = false;
    const begun = this.#begin().finally(() => (isReady = true));
    while (!isReady) await this.#clock.pass(10);
    await begun;
    await this.wait(2);
    this.changed.clear();
  }

  /** Seconds. */
  async wait(seconds: number): Promise<void> {
    await this.#clock!.pass(seconds * 1000);
  }

  /** Until the next time that the clock on the wall says this, and a moment more. */
  async until(time: string): Promise<void> {
    await this.#clock!.passUntil(time);
    await this.wait(2);
  }

  /** Something happens in the home, such as ("hall-motion.motion", true), or a person turns on a lamp. */
  async happens(place: string, value: Json, seconds = 1): Promise<void> {
    const [key, port] = place.split(".") as [string, string];
    this.#show(key, port, value);
    if (port in this.#ports.get(key)!.ins) (this.user.object(`home/${key}`) as any).ins[port].set(value);
    await this.wait(seconds);
  }

  async press(key: string, seconds = 1): Promise<void> {
    this.#objects.get(key).events.pressed.emit();
    await this.wait(seconds);
  }

  async somebodyIsHome(isHome: boolean): Promise<void> {
    const shared = this.#broker.snapshot().objects.find(({ name }) => name === SOMEBODY_HOME)!;
    (this.user.object(shared.id) as any).ins.value.set(isHome);
    await this.wait(1);
  }

  valueOf(place: string): Json {
    return this.#state.get(place) ?? null;
  }

  /** Fails with a sentence for people. */
  expect(place: string, wanted: Json | RegExp, when: string): void {
    const value = this.valueOf(place);
    if (wanted instanceof RegExp ? wanted.test(String(value)) : value === wanted) return;
    throw new Error(`${place} was ${JSON.stringify(value)}, and not ${wanted instanceof RegExp ? wanted : JSON.stringify(wanted)}, ${when}`);
  }

  /** Runs the only function that was written, with these values for its inputs in order. */
  async tryWritten(...given: Json[]): Promise<Json> {
    const { ins, outs, code } = this.written.at(-1)!;
    const values = Object.fromEntries(Object.keys(ins).map((name, index) => [name, given[index] ?? null]));
    const result = await this.user.object("flow/Functions", "Functions@1").calls.try({ ins, outs, code, values } as never);
    return Object.values(result.outs)[0] as Json;
  }

  #end(): void {
    this.#server?.close();
    for (const hub of this.#hubs.splice(0)) hub.close();
    this.#broker.close();
  }

  close(): void {
    this.#end();
    this.#clock?.close();
    rmSync(this.#folder, { recursive: true, force: true });
  }
}
