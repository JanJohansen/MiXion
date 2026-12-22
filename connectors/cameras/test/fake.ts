// A camera that speaks RTSP, as the doorbell from Reolink does. It sends two seconds of H.264 and one of
// AAC again and again, made with ffmpeg: a test picture of 320 × 240 with 10 pictures each second and a
// whole one each second, and a tone of 440 Hz at 16 kHz.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";

export const USER = "viewer";
export const PASSWORD = "secret password";
const REALM = "Fake camera";
const PATH = "/h264Preview_01_sub";

export interface FakeOptions {
  /** How the camera asks for the password. */
  login?: "digest" | "basic" | "none";
  video?: "H264" | "H265";
  audio?: "aac" | "pcma" | "none";
  /** Whether the SPS and PPS are told in the description too. */
  hasSprop?: boolean;
  /** Pictures each second. */
  rate?: number;
  /** Stops sending after this many pictures, but keeps the connection. */
  stopAfter?: number;
}

/** The parts of each picture, without start codes. */
export function picturesIn(stream: Uint8Array): Uint8Array[][] {
  const parts: Uint8Array[] = [];
  let begin = -1;
  for (let at = 0; at + 3 <= stream.length; at++) {
    if (stream[at] === 0 && stream[at + 1] === 0 && stream[at + 2] === 1) {
      if (begin >= 0) parts.push(trimZeros(stream.subarray(begin, at)));
      begin = at + 3;
      at += 2;
    }
  }
  if (begin >= 0) parts.push(stream.subarray(begin));
  // Each picture begins with an access unit delimiter, type 9.
  const pictures: Uint8Array[][] = [];
  for (const part of parts) {
    if ((part[0]! & 0x1f) === 9) pictures.push([]);
    else pictures.at(-1)?.push(part);
  }
  return pictures;
}

const trimZeros = (part: Uint8Array) => {
  let end = part.length;
  while (end > 0 && part[end - 1] === 0) end--;
  return part.subarray(0, end);
};

/** The frames of AAC without their headers of 7 bytes. */
export function aacFrames(stream: Uint8Array): Uint8Array[] {
  const frames: Uint8Array[] = [];
  for (let at = 0; at + 7 <= stream.length; ) {
    const length = ((stream[at + 3]! & 3) << 11) | (stream[at + 4]! << 3) | (stream[at + 5]! >> 5);
    frames.push(stream.subarray(at + 7, at + length));
    at += length;
  }
  return frames;
}

export const PICTURES = picturesIn(readFileSync(new URL("./camera.h264", import.meta.url)));
export const AUDIO = aacFrames(readFileSync(new URL("./camera.aac", import.meta.url)));
/** AAC LC, 16 kHz, one channel. */
const AAC_CONFIG = "1408";

export class FakeCamera {
  readonly #server: Server;
  readonly #options: Required<FakeOptions>;
  readonly #sockets = new Set<Socket>();
  #port = 0;
  /** What has happened, for the tests. */
  connections = 0;
  refused = 0;
  playing = 0;
  picturesSent = 0;
  /** The methods that were asked for, in order. */
  asked: string[] = [];

  private constructor(options: FakeOptions) {
    this.#options = { login: "digest", video: "H264", audio: "aac", hasSprop: true, rate: 10, stopAfter: Infinity, ...options };
    this.#server = createServer((socket) => this.#serve(socket));
  }

  static async start(options: FakeOptions = {}, port = 0): Promise<FakeCamera> {
    const camera = new FakeCamera(options);
    await new Promise<void>((resolve) => camera.#server.listen(port, "127.0.0.1", resolve));
    camera.#port = (camera.#server.address() as { port: number }).port;
    return camera;
  }

  get address(): string {
    return `rtsp://127.0.0.1:${this.#port}${PATH}`;
  }

  /** Ends all connections, as when the camera loses its Wi-Fi. */
  cut(): void {
    for (const socket of this.#sockets) socket.destroy();
  }

  stop(): void {
    this.cut();
    this.#server.close();
  }

  #serve(socket: Socket): void {
    this.connections++;
    this.#sockets.add(socket);
    const nonce = createHash("md5").update(String(Math.random())).digest("hex");
    let buffer = "";
    let timers: ReturnType<typeof setInterval>[] = [];
    const channels = new Map<string, number>();
    const stopSending = () => {
      timers.forEach(clearInterval);
      timers = [];
    };
    socket.on("close", () => {
      stopSending();
      this.#sockets.delete(socket);
    });
    socket.on("error", () => {});
    socket.on("data", (data) => {
      buffer += data.toString("latin1");
      for (let end = buffer.indexOf("\r\n\r\n"); end >= 0; end = buffer.indexOf("\r\n\r\n")) {
        const [first = "", ...lines] = buffer.slice(0, end).split("\r\n");
        buffer = buffer.slice(end + 4);
        const [method = "", uri = ""] = first.split(" ");
        const headers = Object.fromEntries(
          lines.map((line) => [line.slice(0, line.indexOf(":")).toLowerCase(), line.slice(line.indexOf(":") + 1).trim()]),
        );
        const answer = (status: string, more: Record<string, string> = {}, body = "") => {
          const all = { CSeq: headers.cseq ?? "0", ...more, ...(body ? { "Content-Length": String(Buffer.byteLength(body)) } : {}) };
          socket.write(`RTSP/1.0 ${status}\r\n${Object.entries(all).map(([name, value]) => `${name}: ${value}\r\n`).join("")}\r\n${body}`);
        };
        this.asked.push(method);
        if (!this.#isAllowed(method, headers.authorization ?? "", nonce)) {
          this.refused++;
          const challenge = this.#options.login === "basic" ? `Basic realm="${REALM}"` : `Digest realm="${REALM}", nonce="${nonce}"`;
          answer("401 Unauthorized", { "WWW-Authenticate": challenge });
          continue;
        }
        if (method === "DESCRIBE") {
          if (!uri.endsWith(PATH)) {
            answer("404 Not Found");
            continue;
          }
          answer("200 OK", { "Content-Type": "application/sdp", "Content-Base": `${this.address}/` }, this.#sdp());
        } else if (method === "SETUP") {
          const interleaved = /interleaved=(\d+)/.exec(headers.transport ?? "")?.[1] ?? "0";
          channels.set(uri.endsWith("trackID=2") ? "audio" : "video", Number(interleaved));
          answer("200 OK", { Session: "12345678;timeout=60", Transport: `RTP/AVP/TCP;unicast;interleaved=${interleaved}-${Number(interleaved) + 1}` });
        } else if (method === "PLAY") {
          answer("200 OK", { Session: "12345678" });
          this.playing++;
          timers = this.#send(socket, channels);
        } else if (method === "TEARDOWN") {
          stopSending();
          answer("200 OK");
        } else answer("200 OK", { Public: "OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN, GET_PARAMETER" });
      }
    });
  }

  #isAllowed(method: string, authorization: string, nonce: string): boolean {
    const { login } = this.#options;
    if (login === "none") return true;
    if (login === "basic") return authorization === `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString("base64")}`;
    const fields = Object.fromEntries([...authorization.matchAll(/(\w+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
    const md5 = (text: string) => createHash("md5").update(text).digest("hex");
    const expected = md5(`${md5(`${USER}:${REALM}:${PASSWORD}`)}:${nonce}:${md5(`${method}:${fields.uri}`)}`);
    return authorization.startsWith("Digest ") && fields.username === USER && fields.response === expected;
  }

  #sdp(): string {
    const { video, audio, hasSprop } = this.#options;
    const [sps, pps] = PICTURES[0]!;
    const sprop = hasSprop ? `;sprop-parameter-sets=${Buffer.from(sps!).toString("base64")},${Buffer.from(pps!).toString("base64")}` : "";
    const lines = [
      "v=0",
      "o=- 1 1 IN IP4 127.0.0.1",
      "s=Session streamed by the fake camera",
      "t=0 0",
      "a=control:*",
      "m=video 0 RTP/AVP 96",
      `a=rtpmap:96 ${video}/90000`,
      `a=fmtp:96 packetization-mode=1${sprop}`,
      "a=control:trackID=1",
    ];
    if (audio === "aac") {
      lines.push(
        "m=audio 0 RTP/AVP 97",
        "a=rtpmap:97 MPEG4-GENERIC/16000/1",
        `a=fmtp:97 streamtype=5; profile-level-id=1; mode=AAC-hbr; sizelength=13; indexlength=3; indexdeltalength=3; config=${AAC_CONFIG}`,
        "a=control:trackID=2",
      );
    }
    if (audio === "pcma") lines.push("m=audio 0 RTP/AVP 8", "a=control:trackID=2");
    return `${lines.join("\r\n")}\r\n`;
  }

  #send(socket: Socket, channels: Map<string, number>): ReturnType<typeof setInterval>[] {
    const timers: ReturnType<typeof setInterval>[] = [];
    const write = (channel: number, packet: Uint8Array) => {
      const head = Uint8Array.of(0x24, channel, packet.length >> 8, packet.length & 0xff);
      socket.write(Buffer.concat([head, packet]));
    };
    const videoChannel = channels.get("video");
    if (videoChannel !== undefined) {
      let sequence = 0;
      let count = 0;
      const send = () => {
        if (count >= this.#options.stopAfter) return;
        const parts = PICTURES[count % PICTURES.length]!;
        const timestamp = count * (90_000 / this.#options.rate);
        count++;
        this.picturesSent++;
        const packets = parts.flatMap((part) => packetsOf(part));
        packets.forEach((payload, index) =>
          write(videoChannel, rtp(96, sequence++, timestamp, index === packets.length - 1, payload)),
        );
      };
      send();
      timers.push(setInterval(send, 1000 / this.#options.rate));
    }
    const audioChannel = channels.get("audio");
    if (audioChannel !== undefined && this.#options.audio === "aac") {
      let sequence = 0;
      let count = 0;
      // 1024 samples in each frame, so 64 ms.
      timers.push(
        setInterval(() => {
          const frame = AUDIO[count % AUDIO.length]!;
          const header = Uint8Array.of(0, 16, frame.length >> 5, (frame.length & 0x1f) << 3);
          write(audioChannel, rtp(97, sequence++, count++ * 1024, true, Buffer.concat([header, frame])));
        }, 64),
      );
    }
    if (audioChannel !== undefined && this.#options.audio === "pcma") {
      let sequence = 0;
      // 20 ms of silence, which is 0xd5 in A-law.
      timers.push(setInterval(() => write(audioChannel, rtp(8, sequence++, sequence * 160, true, new Uint8Array(160).fill(0xd5))), 20));
    }
    return timers;
  }
}

/** One part in one packet if it fits, else in fragments (FU-A). */
function packetsOf(part: Uint8Array, most = 1200): Uint8Array[] {
  if (part.length <= most) return [part];
  const packets: Uint8Array[] = [];
  const type = part[0]! & 0x1f;
  const indicator = (part[0]! & 0xe0) | 28;
  for (let at = 1; at < part.length; at += most) {
    const fragment = part.subarray(at, Math.min(part.length, at + most));
    const header = (at === 1 ? 0x80 : 0) | (at + most >= part.length ? 0x40 : 0) | type;
    packets.push(Buffer.concat([Uint8Array.of(indicator, header), fragment]));
  }
  return packets;
}

export function rtp(payloadType: number, sequence: number, timestamp: number, marker: boolean, payload: Uint8Array): Uint8Array {
  const head = new Uint8Array(12);
  head[0] = 0x80;
  head[1] = (marker ? 0x80 : 0) | payloadType;
  new DataView(head.buffer).setUint16(2, sequence & 0xffff);
  new DataView(head.buffer).setUint32(4, timestamp >>> 0);
  new DataView(head.buffer).setUint32(8, 0x12345678);
  return Buffer.concat([head, payload]);
}

if (import.meta.main) {
  const camera = await FakeCamera.start({}, Number(process.argv[2] ?? 8554));
  console.log(`A pretended camera at ${camera.address}, with the user ${USER} and the password ${PASSWORD}`);
  let playing = 0;
  setInterval(() => {
    if (camera.playing === playing) return;
    playing = camera.playing;
    console.log(`Sending: ${playing} times`);
  }, 100);
  // The test reads these, to know whether the camera rests.
  let teardowns = 0;
  setInterval(() => {
    const count = camera.asked.filter((method) => method === "TEARDOWN").length;
    if (count === teardowns) return;
    teardowns = count;
    console.log(`Stopped: ${teardowns} times`);
  }, 100);
}
