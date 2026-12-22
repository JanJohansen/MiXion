import { afterAll, expect, test } from "bun:test";
import { Broker, isWhole, type Picture, type AudioFrame } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { type CameraSettings, startConnector } from "../connector";
import { H264Pictures } from "../h264";
import { addressOf, parseSdp, type Packet } from "../rtsp";
import { adtsHeader, audioDecoderFor, configOf, framesOf } from "../audio";
import { FakeCamera, type FakeOptions, PASSWORD, PICTURES, rtp, AUDIO, USER } from "./fake";

const cleanUps: (() => void)[] = [];
afterAll(() => cleanUps.forEach((cleanUp) => cleanUp()));

async function until(condition: () => unknown, what = String(condition), ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${what}`);
    await Bun.sleep(5);
  }
}

const typesOf = (data: Uint8Array) => {
  const types: number[] = [];
  for (let at = 0; at + 4 < data.length; at++) {
    if (data[at] === 0 && data[at + 1] === 0 && data[at + 2] === 0 && data[at + 3] === 1) types.push(data[at + 4]! & 0x1f);
  }
  return types;
};

/** The packets of the pictures, with FU-A for large parts, as the fake camera sends them. */
function packetsOf(pictures: Uint8Array[][]): Packet[] {
  const packets: Packet[] = [];
  let sequence = 0;
  pictures.forEach((parts, index) => {
    const payloads = parts.flatMap((part) => {
      if (part.length <= 1200) return [part];
      const fragments: Uint8Array[] = [];
      for (let at = 1; at < part.length; at += 1200) {
        const header = (at === 1 ? 0x80 : 0) | (at + 1200 >= part.length ? 0x40 : 0) | (part[0]! & 0x1f);
        fragments.push(Buffer.concat([Uint8Array.of((part[0]! & 0xe0) | 28, header), part.subarray(at, at + 1200)]));
      }
      return fragments;
    });
    payloads.forEach((payload, at) =>
      packets.push({ marker: at === payloads.length - 1, sequence: sequence++, timestamp: index * 9000, payload }),
    );
  });
  return packets;
}

test("pictures are put together, and each whole one has its SPS and PPS", () => {
  const made: Uint8Array[] = [];
  const pictures = new H264Pictures((data) => made.push(data));
  for (const packet of packetsOf(PICTURES)) pictures.add(packet);
  expect(made.length).toBe(PICTURES.length);
  // The camera only sent them before the first one.
  expect(typesOf(made[0]!)).toEqual([7, 8, 6, 5]);
  expect(typesOf(made[10]!)).toEqual([7, 8, 5]);
  expect(typesOf(made[1]!)).toEqual([1]);
  expect(made.map((data) => isWhole({ format: "h264", data }))).toEqual(PICTURES.map((_, index) => index % 10 === 0));
  // The same bytes as in the file, with start codes.
  expect(made[1]).toEqual(Buffer.concat([Uint8Array.of(0, 0, 0, 1), PICTURES[1]![0]!]));
});

test("after a lost packet, it goes on with the next whole picture", () => {
  const made: number[] = [];
  let count = 0;
  const pictures = new H264Pictures((data) => made.push(isWhole({ format: "h264", data }) ? 100 + count : count));
  const packets = packetsOf(PICTURES);
  const lost = packets.findIndex(({ timestamp }) => timestamp === 3 * 9000);
  packets.forEach((packet, index) => {
    count = packet.timestamp / 9000;
    if (index !== lost) pictures.add(packet);
  });
  expect(made.slice(0, 4)).toEqual([100, 1, 2, 110]);
  expect(made.length).toBe(PICTURES.length - 7);
});

test("it waits for a whole picture, and SPS and PPS can come from the description", () => {
  const made: Uint8Array[] = [];
  const [sps, pps] = PICTURES[0]!;
  const sprop = `${Buffer.from(sps!).toString("base64")},${Buffer.from(pps!).toString("base64")}`;
  const pictures = new H264Pictures((data) => made.push(data), { sprop });
  // Begins with the second, and the camera does not repeat them.
  for (const packet of packetsOf(PICTURES.slice(1, 11).map((parts) => parts))) pictures.add(packet);
  expect(made.length).toBe(1);
  expect(typesOf(made[0]!)).toEqual([7, 8, 5]);
});

test("several parts in one packet are understood (STAP-A)", () => {
  const made: Uint8Array[] = [];
  const pictures = new H264Pictures((data) => made.push(data));
  const [sps, pps, , idr] = PICTURES[0]!;
  const sizeOf = (part: Uint8Array) => Uint8Array.of(part.length >> 8, part.length & 0xff);
  const stap = Buffer.concat([Uint8Array.of(24), sizeOf(sps!), sps!, sizeOf(pps!), pps!]);
  pictures.add({ marker: false, sequence: 1, timestamp: 0, payload: stap });
  for (const packet of packetsOf([[idr!]])) pictures.add({ ...packet, sequence: packet.sequence + 2 });
  expect(typesOf(made[0]!)).toEqual([7, 8, 5]);
});

test("a picture that is too large is left out", () => {
  const made: Uint8Array[] = [];
  const pictures = new H264Pictures((data) => made.push(data), { mostBytes: 100 });
  for (const packet of packetsOf(PICTURES.slice(0, 3))) pictures.add(packet);
  expect(made).toEqual([]);
});

test("the description tells the tracks and where to set them up", () => {
  const sdp = [
    "v=0",
    "a=control:*",
    "m=video 0 RTP/AVP 96",
    "a=rtpmap:96 H264/90000",
    "a=fmtp:96 packetization-mode=1; sprop-parameter-sets=Z0LAHg==,aM48gA==",
    "a=control:trackID=1",
    "m=audio 0 RTP/AVP 97",
    "a=rtpmap:97 MPEG4-GENERIC/16000/1",
    "a=fmtp:97 mode=AAC-hbr;config=1408",
    "a=control:rtsp://10.0.0.2/other/trackID=2",
    "m=audio 0 RTP/AVP 0",
  ].join("\r\n");
  expect(parseSdp(sdp, "rtsp://10.0.0.2/h264Preview_01_sub/")).toEqual([
    {
      kind: "video",
      codec: "H264",
      payload: 96,
      clockRate: 90_000,
      channels: 1,
      fmtp: { "packetization-mode": "1", "sprop-parameter-sets": "Z0LAHg==,aM48gA==" },
      control: "rtsp://10.0.0.2/h264Preview_01_sub/trackID=1",
    },
    { kind: "audio", codec: "MPEG4-GENERIC", payload: 97, clockRate: 16_000, channels: 1, fmtp: { mode: "AAC-hbr", config: "1408" }, control: "rtsp://10.0.0.2/other/trackID=2" },
    { kind: "audio", codec: "PCMU", payload: 0, clockRate: 8000, channels: 1, fmtp: {}, control: "rtsp://10.0.0.2/h264Preview_01_sub/" },
  ]);
});

test("an address without rtsp:// gets it, and others are refused", () => {
  expect(addressOf(" 192.168.1.20/h264Preview_01_sub ").href).toBe("rtsp://192.168.1.20/h264Preview_01_sub");
  expect(() => addressOf("http://192.168.1.20/")).toThrow("not an RTSP address");
});

test("AAC is decoded into samples", async () => {
  const config = configOf("1408");
  expect(config).toEqual({ profile: 2, rateIndex: 8, channels: 1 });
  expect([...adtsHeader(config, 100)]).toEqual([0xff, 0xf1, 0x60, 0x40, 0x0d, 0x7f, 0xfc]);
  const frames: AudioFrame[] = [];
  const track = { kind: "audio", codec: "MPEG4-GENERIC", payload: 97, clockRate: 16_000, channels: 1, control: "" } as const;
  const decoder = await audioDecoderFor({ ...track, fmtp: { mode: "AAC-hbr", config: "1408" } }, (frame) => frames.push(frame));
  if ("problem" in decoder) throw new Error(decoder.problem);
  // Two frames in one packet, as some cameras send them.
  const [first, second] = [AUDIO[3]!, AUDIO[4]!];
  const header = Uint8Array.of(0, 32, first.length >> 5, (first.length & 0x1f) << 3, second.length >> 5, (second.length & 0x1f) << 3);
  expect(framesOf(Buffer.concat([header, first, second]), 13, 3, 3)).toEqual([first, second]);
  for (const frame of AUDIO.slice(0, 10)) {
    const head = Uint8Array.of(0, 16, frame.length >> 5, (frame.length & 0x1f) << 3);
    decoder.add({ marker: true, sequence: 0, timestamp: 0, payload: Buffer.concat([head, frame]) });
  }
  decoder.stop();
  const samples = frames.flatMap(({ samples }) => [...samples]);
  expect(frames[0]).toMatchObject({ sampleRate: 16_000, channels: 1 });
  expect(samples.length).toBeGreaterThan(8 * 1024);
  // The tone of ffmpeg's sine is at 1/8 of the loudest.
  const loudest = Math.max(...samples.slice(4096).map(Math.abs));
  expect(loudest).toBeGreaterThan(3000);
  expect(loudest).toBeLessThan(5000);
});

test("G.711 is understood, and other audio is told", async () => {
  const frames: AudioFrame[] = [];
  const track = { kind: "audio", payload: 8, clockRate: 8000, channels: 1, fmtp: {}, control: "" } as const;
  const alaw = await audioDecoderFor({ ...track, codec: "PCMA" }, (frame) => frames.push(frame));
  const ulaw = await audioDecoderFor({ ...track, codec: "PCMU" }, (frame) => frames.push(frame));
  if ("problem" in alaw || "problem" in ulaw) throw new Error("Not understood");
  alaw.add({ marker: true, sequence: 0, timestamp: 0, payload: Uint8Array.of(0xd5, 0x55, 0x2a, 0xaa) });
  ulaw.add({ marker: true, sequence: 0, timestamp: 0, payload: Uint8Array.of(0xff, 0x7f, 0x00, 0x80) });
  expect(frames.map(({ samples }) => [...samples])).toEqual([
    [8, -8, -32256, 32256],
    [0, 0, -32124, 32124],
  ]);
  const other = await audioDecoderFor({ ...track, codec: "MPEG4-LATM" }, () => {});
  expect("problem" in other && other.problem).toContain("MPEG4-LATM");
});

interface Trial {
  camera: FakeCamera;
  user: Hub;
  at(port: string): any;
}

async function start(options: FakeOptions = {}, settings: Partial<CameraSettings> = {}): Promise<Trial> {
  const camera = await FakeCamera.start(options);
  const broker = new Broker({ onWarning: () => {} });
  const hub = createHub({ broker, uid: "plugin-cameras", onWarning: () => {} });
  const user = createHub({ broker, uid: "user", onWarning: () => {} });
  const door = { name: "Door", address: camera.address, user: USER, password: PASSWORD, ...settings };
  const connector = await startConnector(hub, { door }, { retryMs: 20, silentMs: 1000 });
  cleanUps.push(() => connector.stop(), () => camera.stop(), () => user.close(), () => hub.close(), () => broker.close());
  const seen = new Map<string, any>();
  const at = (port: string) => {
    if (!seen.has(port)) {
      seen.set(port, undefined);
      user
        .object("plugin-cameras/door")
        .port(port as "outs.error")
        .subscribe((value) => void seen.set(port, value));
    }
    return seen.get(port);
  };
  return { camera, user, at };
}

const video = (user: Hub) => user.object("plugin-cameras/door").port("outs.video");
const audio = (user: Hub) => user.object("plugin-cameras/door").port("outs.audio");

test.concurrent("the camera is found as a VideoSource and as an AudioSource", async () => {
  const { user } = await start();
  for (const type of ["VideoSource", "AudioSource"]) {
    const found = user.discover(type);
    await until(() => found.objects.length === 1);
    expect(found.objects[0]!.id).toBe("plugin-cameras/door");
  }
});

test.concurrent("the camera is only connected while somebody watches, and sends H.264", async () => {
  const { camera, user, at } = await start();
  await until(() => at("outs.error") === "");
  await Bun.sleep(100);
  expect(camera.connections).toBe(0);
  const seen: { picture: Picture; start: boolean }[] = [];
  const stop = video(user).listen((picture: Picture, { start }) => seen.push({ picture, start }));
  await until(() => seen.length >= 12, `12 pictures, got ${seen.length}`);
  // It begins with a whole picture, and the next whole one comes after 10.
  expect(seen.slice(0, 11).map(({ start }) => start)).toEqual([true, ...new Array(9).fill(false), true]);
  expect(seen[0]!.picture.format).toBe("h264");
  expect(typesOf(seen[10]!.picture.data)).toEqual([7, 8, 5]);
  stop();
  await until(() => camera.asked.includes("TEARDOWN"));
  expect(camera.connections).toBe(1);
  expect(camera.asked.slice(0, 5)).toEqual(["DESCRIBE", "DESCRIBE", "SETUP", "SETUP", "PLAY"]);
});

test.concurrent("the audio of the camera comes as samples while somebody listens", async () => {
  const { user, camera } = await start();
  const frames: AudioFrame[] = [];
  const stop = audio(user).listen((frame: AudioFrame) => frames.push(frame));
  await until(() => frames.length >= 5);
  expect(frames[0]).toMatchObject({ sampleRate: 16_000, channels: 1 });
  expect(frames[0]!.samples.length).toBe(1024);
  stop();
  await until(() => camera.asked.includes("TEARDOWN"));
});

test.concurrent("Basic, G.711 and a camera that needs no password", async () => {
  for (const options of [{ login: "basic", audio: "pcma" }, { login: "none", audio: "none" }] as FakeOptions[]) {
    const { user } = await start(options);
    let [pictures, frames] = [0, 0];
    const stops = [video(user).listen(() => pictures++), audio(user).listen(() => frames++)];
    await until(() => pictures >= 3 && (options.audio === "none" || frames >= 3));
    stops.forEach((stop) => stop());
  }
});

test.concurrent("a refused password is not tried again until somebody else begins to watch", async () => {
  const { camera, user, at } = await start({}, { password: "wrong" });
  const stop = video(user).listen(() => {});
  await until(() => at("outs.error") === "The camera refuses the user or the password");
  await Bun.sleep(200);
  expect(camera.connections).toBe(1);
  stop();
  await Bun.sleep(50);
  video(user).listen(() => {});
  await until(() => camera.connections === 2);
});

test.concurrent("without a user, it tells that one is needed", async () => {
  const { user, at } = await start({}, { user: "", password: "" });
  video(user).listen(() => {});
  await until(() => at("outs.error") === "The camera needs a user and a password");
});

test.concurrent("it connects again when the connection is lost, or when no pictures come", async () => {
  const { camera, user, at } = await start({ stopAfter: 15 });
  at("outs.error");
  let count = 0;
  video(user).listen(() => count++);
  await until(() => count >= 15 && camera.playing === 1);
  // It stops sending, but keeps the connection.
  await until(() => camera.playing === 2, "asked again", 4000);
  // The problem is gone when the first picture comes.
  await until(() => at("outs.error") === "");
  camera.cut();
  await until(() => camera.playing === 3);
});

test.concurrent("H.265, a wrong path and a wrong address are told", async () => {
  const h265 = await start({ video: "H265" });
  video(h265.user).listen(() => {});
  await until(() => h265.at("outs.error")?.startsWith("The camera sends H.265"));

  const path = await start();
  const wrong = await start({}, { address: `${path.camera.address}x` });
  video(wrong.user).listen(() => {});
  await until(() => wrong.at("outs.error")?.includes("does not know this address"));

  const bad = await start({}, { address: "http://camera" });
  await until(() => bad.at("outs.error")?.includes("not an RTSP address"));

  const away = await start({}, { address: "rtsp://127.0.0.1:1/x" });
  video(away.user).listen(() => {});
  await until(() => away.at("outs.error")?.startsWith("The camera cannot be reached"));
});

test("an RTP packet with padding and an extension is read", async () => {
  const { parseRtp } = await import("../rtsp");
  const packet = rtp(96, 7, 1234, true, Uint8Array.of(1, 2, 3));
  expect(parseRtp(packet)).toEqual({ marker: true, sequence: 7, timestamp: 1234, payload: Uint8Array.of(1, 2, 3) });
  const padded = Buffer.concat([packet, Uint8Array.of(0, 0, 3)]);
  padded[0]! |= 0x20;
  expect(parseRtp(padded)?.payload).toEqual(Uint8Array.of(1, 2, 3));
  const extended = Buffer.concat([packet.subarray(0, 12), Uint8Array.of(0xbe, 0xde, 0, 1, 9, 9, 9, 9), Uint8Array.of(1, 2, 3)]);
  extended[0]! |= 0x10;
  expect(parseRtp(extended)?.payload).toEqual(Uint8Array.of(1, 2, 3));
});
