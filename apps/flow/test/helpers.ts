import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker, type StoredState } from "@mixion/core";
import logic from "@mixion/node-types-logic";
import math from "@mixion/node-types-math";
import time from "@mixion/node-types-time";
import { createHub, type Hub, type RemoteObject } from "@mixion/sdk";
import type { DefinitionOf } from "@mixion/sdk";
import type { NodeType } from "@mixion/sdk/node-type";
import { type FlowServer, startFlowServer } from "../server/server";
import type { FlowContent } from "../shared/flow";

const cleanUps: (() => void)[] = [];
/** For afterEach in each file. Here it would only work in the first file that uses this one. */
export function cleanUp(): void {
  for (const action of cleanUps.splice(0).reverse()) action();
}

/** A hub in this process, a flow server and an editor. Any of them can be restarted. */
export class Setup {
  readonly folder = mkdtempSync(join(tmpdir(), "mixion-flow-"));
  readonly warnings: string[] = [];
  readonly extra: NodeType[];
  broker = this.#broker();
  user = this.connect("user");
  flowHub!: Hub;
  server: FlowServer | null = null;

  constructor(extra: NodeType[] = []) {
    this.extra = extra;
    cleanUps.push(() => {
      this.server?.close();
      this.broker.close();
      rmSync(this.folder, { recursive: true, force: true });
    });
  }

  static async start(extra: NodeType[] = []): Promise<Setup> {
    const setup = new Setup(extra);
    await setup.startServer();
    return setup;
  }

  #broker(stored?: StoredState): Broker {
    const onWarning = (text: string) => this.warnings.push(text);
    return new Broker({ onWarning, removeAfterMs: 30, ...(stored && { stored }) });
  }

  connect(uid: string): Hub {
    const hub = createHub({ broker: this.broker, uid, onWarning: (text) => this.warnings.push(text) });
    cleanUps.push(() => hub.close());
    return hub;
  }

  async startServer(): Promise<void> {
    this.flowHub = this.connect("flow");
    const nodeTypes = [...logic, ...math, ...time, ...this.extra];
    this.server = await startFlowServer(this.flowHub, { folder: this.folder, nodeTypes });
  }

  /** The hub and the flow server end, and start with what the hub has saved. `change` can make it older. */
  async restartAll(change: (values: Record<string, Record<string, any>>) => void = () => {}): Promise<void> {
    this.stopServer();
    const stored = this.broker.snapshot();
    const values = Object.fromEntries(stored.objects.map(({ id }) => [id, this.broker.storedValues(id) ?? {}]));
    this.broker.close();
    const copy = JSON.parse(JSON.stringify({ ...stored, values }));
    change(copy.values);
    this.broker = this.#broker(copy);
    this.user = this.connect("user");
    await this.startServer();
  }

  /** As when the process ends. */
  stopServer(): void {
    this.server?.close();
    this.flowHub.close();
    this.server = null;
  }

  async newFlow(key: string, draft: FlowContent): Promise<Flow> {
    const flow = await this.user.create("Flow@1", { key, ins: { draft } });
    return flow as Flow;
  }

  /** Shares a lamp and remembers everything that it was told to do. */
  async lamp(uid: string): Promise<{ hub: Hub; told: (boolean | null)[]; id: string }> {
    const hub = this.connect(uid);
    const lamp = await hub.share("Lamp@1", { key: "lamp" });
    const told: (boolean | null)[] = [];
    lamp.ins.on.onChange((on) => {
      told.push(on);
      lamp.outs.on.set(on);
    });
    return { hub, told, id: lamp.id };
  }

  async sensor(uid: string, value: boolean | null = null) {
    const hub = this.connect(uid);
    const sensor = await hub.share("Switchable@1", { key: "sensor" });
    if (value !== null) sensor.outs.on.set(value);
    return { hub, sensor, id: sensor.id };
  }
}

export type Flow = RemoteObject<DefinitionOf<"Flow@1">>;

export async function until(condition: () => unknown, what = condition.toString()): Promise<void> {
  const end = Date.now() + 4000;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${what}`);
    await Bun.sleep(2);
  }
}
