// The load test, with its results in DESIGN 10: many clients, streams, views and recorded ports on one hub.
//
//   bun scripts/load-test.ts [--mbps 0.4] [--seconds 20] [--views 200]
//
// The hub, the Recorder, and the clients run in processes of their own, with empty data, on port
// 7499. A view is a client that receives a stream of pretended video.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Picture } from "../packages/core/src";
import { startRecorder } from "../apps/recorder/server/recorder";
import { startHub } from "../packages/hub/src";
import { createHub, type Hub, memoryKey } from "../packages/sdk/src";

const PORT = 7499;
const CLIENTS = 300;
const STREAMS = 30;
const RECORDED = 100;
const FRAMES_PER_SECOND = 25;
const VALUES_PER_SECOND = 5;
/** One process could not receive for so many without being the slowest part itself. */
const VIEW_PROCESSES = 6;

const { values: options } = parseArgs({
  options: {
    role: { type: "string", default: "" },
    part: { type: "string", default: "0" },
    mbps: { type: "string", default: "0.4" },
    seconds: { type: "string", default: "20" },
    views: { type: "string", default: "200" },
    folder: { type: "string", default: "" },
  },
});
const VIEWS = Number(options.views);
const seconds = Number(options.seconds);
const frameBytes = Math.round((Number(options.mbps) * 1e6) / 8 / FRAMES_PER_SECOND);

const exactTime = () => performance.timeOrigin + performance.now();
const keyOf = (uid: string) => uid.padEnd(32, "-");
const connect = (uid: string): Hub =>
  createHub({ url: `ws://127.0.0.1:${PORT}`, uid, keys: memoryKey(keyOf(uid)), onWarning: (text) => console.log(`${uid}: ${text}`) });

const others = Array.from({ length: Math.max(0, CLIENTS - STREAMS - VIEWS - 1) }, (_, index) => `other-${index}`);
const sources = Array.from({ length: STREAMS }, (_, index) => `source-${index}`);
const viewers = Array.from({ length: VIEWS }, (_, index) => `viewer-${index}`);

/** Every process measures from "measure" to "report". */
interface Report {
  delays?: number[];
  frames?: number;
  lost?: number;
  callDelays?: number[];
  cpu: number;
  memory: number;
}
let measure = (): void => {};
let report = (): Partial<Report> => ({});

if (options.role === "hub") {
  const all = { share: ["*"], read: ["*"], control: ["*"], edit: ["*"], create: ["*"], act: [], record: true, code: true, system: true, admin: true };
  startHub({
    port: PORT,
    file: join(options.folder, "hub.sqlite"),
    trusted: ["recorder", ...others, ...sources, ...viewers].map((uid) => ({ uid, key: keyOf(uid), permissions: all })),
  });
} else if (options.role === "recorder") {
  await startRecorder(connect("recorder"), { file: join(options.folder, "history.sqlite") });
} else if (options.role === "sources") {
  const type = { name: "load.Camera", version: 1, outs: { video: "video" } } as const;
  for (const uid of sources) {
    const hub = connect(uid);
    const camera = await hub.share(await hub.defineType(type), { key: "camera" });
    setInterval(() => {
      const data = new Uint8Array(frameBytes);
      new DataView(data.buffer).setFloat64(0, exactTime());
      camera.outs.video.write({ format: "jpeg", data });
    }, 1000 / FRAMES_PER_SECOND);
  }
} else if (options.role === "viewers") {
  const part = Number(options.part);
  let [delays, frames, lost] = [[] as number[], 0, 0];
  measure = () => void ([delays, frames, lost] = [[], 0, 0]);
  report = () => ({ delays, frames, lost });
  viewers.forEach((uid, index) => {
    if (index % VIEW_PROCESSES !== part) return;
    let latest = 0;
    const listener = ({ data }: Picture, { seq }: { seq: number }) => {
      if (latest > 0) lost += seq - latest - 1;
      latest = seq;
      frames++;
      delays.push(exactTime() - new DataView(data.buffer, data.byteOffset).getFloat64(0));
    };
    connect(uid).object(`source-${index % STREAMS}/camera`).port("outs.video").listen(listener);
  });
} else if (options.role === "others") {
  // They have the ports that are recorded, and call each other.
  const type = { name: "load.Sensor", version: 1, outs: { value: "number" }, calls: { ping: {} } } as const;
  const hubs = others.map(connect);
  for (let index = 0; index < RECORDED; index++) {
    const hub = hubs[index % hubs.length]!;
    const sensor = await hub.share(await hub.defineType(type), { key: `sensor-${index}` });
    sensor.calls.ping.handle(() => {});
    setInterval(() => sensor.outs.value.set(Math.random()), 1000 / VALUES_PER_SECOND);
  }
  const rule = { select: { type: "load.Sensor", port: "outs.value" } };
  await hubs[0]!.object("recorder/main", "Recorder@1").ins.rules.set({ all: rule });
  let callDelays: number[] = [];
  measure = () => void (callDelays = []);
  report = () => ({ callDelays });
  let count = 0;
  setInterval(async () => {
    const index = count++ % RECORDED;
    const target = hubs[(index + 1) % hubs.length]!.object(`${hubs[index % hubs.length]!.uid}/sensor-${index}`);
    const start = performance.now();
    await target.calls.ping!();
    callDelays.push(performance.now() - start);
  }, 20);
}

if (options.role) {
  let before = process.cpuUsage();
  process.on("message", (message: string) => {
    if (message === "measure") {
      before = process.cpuUsage();
      measure();
    } else if (message === "report") {
      const { user, system } = process.cpuUsage(before);
      process.send!({ ...report(), cpu: (user + system) / 1e6 / seconds, memory: process.memoryUsage().rss / 1e6 });
    } else process.exit();
  });
  process.send!("ready");
} else await run();

async function run(): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "mixion-load-"));
  const running: { role: string; process: Bun.Subprocess; report: Promise<Report> }[] = [];
  const begin = async (role: string, part = 0) => {
    const ready = Promise.withResolvers<void>();
    const reported = Promise.withResolvers<Report>();
    const child = Bun.spawn(
      [process.execPath, import.meta.path, "--role", role, "--part", String(part), "--folder", folder,
        "--mbps", options.mbps, "--seconds", options.seconds, "--views", options.views],
      { stdio: ["ignore", "inherit", "inherit"], ipc: (message) => (message === "ready" ? ready.resolve() : reported.resolve(message as Report)) },
    );
    running.push({ role, process: child, report: reported.promise });
    const ended = child.exited.then(() => Promise.reject(new Error(`"${role}" ended before it was ready`)));
    await Promise.race([ready.promise, ended]);
  };
  const tell = (message: string) => running.forEach(({ process }) => process.send(message));
  try {
    for (const role of ["hub", "recorder", "sources", "others"]) await begin(role);
    await Promise.all(Array.from({ length: VIEW_PROCESSES }, (_, part) => begin("viewers", part)));
    await Bun.sleep(5000);
    tell("measure");
    await Bun.sleep(seconds * 1000);
    tell("report");
    const reports = await Promise.all(running.map(async ({ role, report }) => ({ role, ...(await report) })));

    const inOrder = (name: "delays" | "callDelays") => reports.flatMap((report) => report[name] ?? []).sort((a, b) => a - b);
    const tellDelays = (delays: number[]) =>
      ["0.5", "0.99", "0.999", "1"]
        .map((share) => `${Number(share) * 100}%: ${delays[Math.min(delays.length - 1, Math.floor(delays.length * Number(share)))]?.toFixed(1)} ms`)
        .join(", ");
    const sum = (name: "frames" | "lost") => reports.reduce((total, report) => total + (report[name] ?? 0), 0);
    const expected = VIEWS * FRAMES_PER_SECOND * seconds;
    console.log(`${CLIENTS} clients, ${STREAMS} streams of ${options.mbps} Mbps, ${VIEWS} views, ${RECORDED} recorded ports, ${seconds} s`);
    console.log(`frames   ${sum("frames")} received of about ${expected}, ${sum("lost")} lost`);
    console.log(`delay    ${tellDelays(inOrder("delays"))}`);
    console.log(`calls    ${tellDelays(inOrder("callDelays"))}`);
    for (const role of ["hub", "recorder"]) {
      const { cpu, memory } = reports.find((report) => report.role === role)!;
      console.log(`${role.padEnd(8)} ${Math.round(cpu * 100)}% of one processor core, ${Math.round(memory)} MB`);
    }
    const busiest = Math.max(...reports.filter(({ role }) => role !== "hub").map(({ cpu }) => cpu));
    console.log(`the busiest of the other processes used ${Math.round(busiest * 100)}% of a core`);
  } finally {
    tell("stop");
    await Promise.all(running.map(({ process }) => process.exited));
    rmSync(folder, { recursive: true, force: true });
  }
}
