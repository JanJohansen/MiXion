// Talks RTSP with a camera (DESIGN 14.15): it asks what the camera sends, and has the pictures and the
// sound sent over the same TCP connection, where nothing is lost on the way.

import { createHash } from "node:crypto";
import { connect, type Socket } from "node:net";

/** The camera has refused the user or the password. Trying again could lock the user. */
export class Refused extends Error {}

export interface Track {
  kind: "video" | "audio";
  /** As the camera calls it, in capitals, such as H264, H265, MPEG4-GENERIC or PCMA. */
  codec: string;
  payload: number;
  /** Of the RTP time, in steps per second. */
  clockRate: number;
  channels: number;
  /** Such as `sprop-parameter-sets` or `config`, with the names in small letters. */
  fmtp: Record<string, string>;
  control: string;
}

export interface Packet {
  marker: boolean;
  sequence: number;
  timestamp: number;
  payload: Uint8Array;
}

export interface Login {
  user: string;
  password: string;
}

interface Response {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const DEFAULT_PORT = 554;
const TIMEOUT_MS = 10_000;
/** Most cameras end a session after 60 seconds without a word. */
const KEEP_ALIVE_MS = 25_000;
const AGENT = "MiXion";

/** Such as 192.168.1.20/h264Preview_01_sub, which gets rtsp:// in front. */
export function addressOf(text: string): URL {
  const trimmed = text.trim();
  const url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `rtsp://${trimmed}`);
  if (url.protocol !== "rtsp:") throw new Error(`${trimmed} is not an RTSP address, which begins with rtsp://`);
  if (!url.hostname) throw new Error(`${trimmed} has no camera in it`);
  return url;
}

/**
 * One session with a camera. `open` describes and sets up the tracks, and `play` makes the camera send
 * them. The connection is closed by `close`, or when the camera closes it.
 */
export class RtspSession {
  readonly #url: URL;
  readonly #login: Login;
  readonly #socket: Socket;
  #buffer = new Uint8Array(0);
  #sequence = 0;
  #waiting = new Map<number, { resolve: (response: Response) => void; reject: (error: Error) => void }>();
  #authorization: ((method: string, uri: string) => string) | null = null;
  #session = "";
  #keepAlive: ReturnType<typeof setInterval> | undefined;
  #channels = new Map<number, (packet: Packet) => void>();
  #closed: Error | null = null;
  #onClose: (error: Error) => void = () => {};

  private constructor(url: URL, login: Login, socket: Socket) {
    this.#url = url;
    this.#login = login;
    this.#socket = socket;
    socket.on("data", (data: Uint8Array) => this.#receive(data));
    socket.on("error", (error) => this.#end(new Error(`The camera cannot be reached: ${error.message}`)));
    socket.on("close", () => this.#end(new Error("The camera has ended the connection")));
  }

  static async connect(address: URL, login: Login, signal: AbortSignal): Promise<RtspSession> {
    // The user and the password are only sent as the camera asks for them.
    const url = new URL(address);
    const fromAddress = { user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) };
    url.username = url.password = "";
    const socket = await new Promise<Socket>((resolve, reject) => {
      const socket = connect({ host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || DEFAULT_PORT });
      const fail = (error: Error) => {
        socket.destroy();
        reject(new Error(`The camera cannot be reached: ${error.message}`));
      };
      const timer = setTimeout(() => fail(new Error("it does not answer")), TIMEOUT_MS);
      const stop = () => fail(new Error("stopped"));
      signal.addEventListener("abort", stop, { once: true });
      socket.once("error", fail);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.off("error", fail);
        signal.removeEventListener("abort", stop);
        resolve(socket);
      });
    });
    socket.setNoDelay(true);
    const session = new RtspSession(url, login.user ? login : fromAddress, socket);
    if (signal.aborted) session.close();
    signal.addEventListener("abort", () => session.close(), { once: true });
    return session;
  }

  set onClose(listener: (error: Error) => void) {
    this.#onClose = listener;
  }

  /** What the camera sends, and where each track is set up. */
  async describe(): Promise<Track[]> {
    const response = await this.#request("DESCRIBE", this.#url.href, { Accept: "application/sdp" });
    const base = response.headers["content-base"] ?? response.headers["content-location"] ?? this.#url.href;
    return parseSdp(response.body, base);
  }

  /** Each track gets two channels on the connection: the even one for RTP, and the next for RTCP. */
  async setUp(track: Track, onPacket: (packet: Packet) => void): Promise<void> {
    const channel = this.#channels.size * 2;
    const headers: Record<string, string> = { Transport: `RTP/AVP/TCP;unicast;interleaved=${channel}-${channel + 1}` };
    const response = await this.#request("SETUP", track.control, headers);
    const given = /interleaved=(\d+)/.exec(response.headers.transport ?? "");
    this.#channels.set(given ? Number(given[1]) : channel, onPacket);
    const [session = "", ...rest] = (response.headers.session ?? "").split(";");
    this.#session ||= session.trim();
    const timeout = rest.map((part) => /timeout=(\d+)/.exec(part)).find(Boolean);
    this.#startKeepAlive(timeout ? Math.min(KEEP_ALIVE_MS, (Number(timeout[1]) * 1000) / 2) : KEEP_ALIVE_MS);
  }

  async play(): Promise<void> {
    await this.#request("PLAY", this.#url.href, { Range: "npt=0.000-" });
  }

  /** With `reason`, the session has failed. */
  close(reason = new Error("Closed")): void {
    if (this.#closed) return;
    if (this.#session) this.#send("TEARDOWN", this.#url.href, {});
    // What is written is sent before the connection ends.
    this.#end(reason, false);
    this.#socket.end();
    setTimeout(() => this.#socket.destroy(), 1000).unref?.();
  }

  #startKeepAlive(everyMs: number): void {
    clearInterval(this.#keepAlive);
    this.#keepAlive = setInterval(() => {
      this.#request("GET_PARAMETER", this.#url.href, {}).catch(() => {
        // Some cameras only know OPTIONS. Any answer keeps the session.
        this.#request("OPTIONS", this.#url.href, {}).catch(() => {});
      });
    }, everyMs);
  }

  async #request(method: string, uri: string, headers: Record<string, string>): Promise<Response> {
    let response = await this.#ask(method, uri, headers);
    if (response.status === 401 && !this.#authorization && this.#login.user) {
      this.#authorization = authorizationFor(response.headers["www-authenticate"] ?? "", this.#login);
      response = await this.#ask(method, uri, headers);
    }
    if (response.status === 401) {
      throw new Refused(this.#login.user ? "The camera refuses the user or the password" : "The camera needs a user and a password");
    }
    if (response.status === 404) throw new Error("The camera does not know this address. Is the part after the camera right?");
    if (response.status === 454 || response.status === 455) throw new Error(`The camera ended the session (${response.status})`);
    if (response.status < 200 || response.status >= 300) throw new Error(`The camera answers ${response.status} to ${method}`);
    return response;
  }

  #ask(method: string, uri: string, headers: Record<string, string>): Promise<Response> {
    if (this.#closed) return Promise.reject(this.#closed);
    return new Promise((resolve, reject) => {
      const sequence = this.#send(method, uri, headers);
      const timer = setTimeout(() => {
        this.#waiting.delete(sequence);
        reject(new Error(`The camera did not answer ${method}`));
      }, TIMEOUT_MS);
      this.#waiting.set(sequence, {
        resolve: (response) => (clearTimeout(timer), resolve(response)),
        reject: (error) => (clearTimeout(timer), reject(error)),
      });
    });
  }

  #send(method: string, uri: string, headers: Record<string, string>): number {
    const sequence = ++this.#sequence;
    const all: Record<string, string> = { CSeq: String(sequence), "User-Agent": AGENT, ...headers };
    if (this.#session) all.Session = this.#session;
    if (this.#authorization) all.Authorization = this.#authorization(method, uri);
    const text = `${method} ${uri} RTSP/1.0\r\n${Object.entries(all)
      .map(([name, value]) => `${name}: ${value}\r\n`)
      .join("")}\r\n`;
    this.#socket.write(text);
    return sequence;
  }

  #receive(data: Uint8Array): void {
    const joined = new Uint8Array(this.#buffer.length + data.length);
    joined.set(this.#buffer);
    joined.set(data, this.#buffer.length);
    let at = 0;
    while (at < joined.length && !this.#closed) {
      const used = joined[at] === 0x24 ? this.#readPacket(joined, at) : this.#readResponse(joined, at);
      if (used === 0) break;
      at += used;
    }
    this.#buffer = joined.slice(at);
    if (this.#buffer.length > 8 * 1024 * 1024) this.#end(new Error("The camera sends what cannot be understood"));
  }

  /** `$`, the channel, two bytes with the length, and the RTP packet. */
  #readPacket(bytes: Uint8Array, at: number): number {
    if (bytes.length < at + 4) return 0;
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!;
    if (bytes.length < at + 4 + length) return 0;
    const onPacket = this.#channels.get(bytes[at + 1]!);
    const packet = onPacket && parseRtp(bytes.subarray(at + 4, at + 4 + length));
    if (packet) onPacket(packet);
    return 4 + length;
  }

  #readResponse(bytes: Uint8Array, at: number): number {
    const end = indexOf(bytes, at, "\r\n\r\n");
    if (end < 0) return 0;
    const head = new TextDecoder().decode(bytes.subarray(at, end));
    const [first = "", ...lines] = head.split("\r\n");
    const headers: Record<string, string> = {};
    for (const line of lines) {
      const colon = line.indexOf(":");
      if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
    const length = Number(headers["content-length"] ?? 0);
    if (bytes.length < end + 4 + length) return 0;
    const body = new TextDecoder().decode(bytes.subarray(end + 4, end + 4 + length));
    const status = /^RTSP\/1\.\d (\d{3})/.exec(first);
    if (!status) {
      // Not an answer, such as a request from the camera itself, which is not needed.
      return end + 4 + length;
    }
    const sequence = Number(headers.cseq);
    const waiting = this.#waiting.get(sequence);
    this.#waiting.delete(sequence);
    waiting?.resolve({ status: Number(status[1]), headers, body });
    return end + 4 + length;
  }

  #end(error: Error, isAbrupt = true): void {
    if (this.#closed) return;
    this.#closed = error;
    clearInterval(this.#keepAlive);
    for (const { reject } of this.#waiting.values()) reject(error);
    this.#waiting.clear();
    if (isAbrupt) this.#socket.destroy();
    this.#onClose(error);
  }
}

function indexOf(bytes: Uint8Array, from: number, text: string): number {
  const codes = [...text].map((char) => char.charCodeAt(0));
  for (let at = from; at <= bytes.length - codes.length; at++) {
    if (codes.every((code, index) => bytes[at + index] === code)) return at;
  }
  return -1;
}

/** Digest if the camera asks for it, else Basic. */
export function authorizationFor(challenge: string, { user, password }: Login): (method: string, uri: string) => string {
  if (/^\s*digest/i.test(challenge)) {
    const fields: Record<string, string> = {};
    for (const [, name, quoted, plain] of challenge.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g)) {
      fields[name!.toLowerCase()] = quoted ?? plain ?? "";
    }
    const { realm = "", nonce = "", opaque, qop } = fields;
    const md5 = (text: string) => createHash("md5").update(text).digest("hex");
    const hasQop = qop?.split(",").some((one) => one.trim() === "auth") ?? false;
    let count = 0;
    return (method, uri) => {
      const first = md5(`${user}:${realm}:${password}`);
      const second = md5(`${method}:${uri}`);
      const parts = [`username="${user}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`];
      if (hasQop) {
        const nc = (++count).toString(16).padStart(8, "0");
        const cnonce = createHash("md5").update(`${Math.random()}`).digest("hex").slice(0, 16);
        parts.push(`qop=auth`, `nc=${nc}`, `cnonce="${cnonce}"`, `response="${md5(`${first}:${nonce}:${nc}:${cnonce}:auth:${second}`)}"`);
      } else parts.push(`response="${md5(`${first}:${nonce}:${second}`)}"`);
      if (opaque !== undefined) parts.push(`opaque="${opaque}"`);
      return `Digest ${parts.join(", ")}`;
    };
  }
  const basic = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
  return () => basic;
}

/** The tracks with video or sound. */
export function parseSdp(sdp: string, base: string): Track[] {
  const tracks: Track[] = [];
  let sessionControl = "";
  let current: Track | null = null;
  for (const line of sdp.split(/\r?\n/)) {
    const media = /^m=(video|audio) \d+ \S+ (\d+)/.exec(line);
    if (media) {
      current = { kind: media[1] as Track["kind"], codec: "", payload: Number(media[2]), clockRate: 0, channels: 1, fmtp: {}, control: "" };
      tracks.push(current);
      continue;
    }
    if (line.startsWith("m=")) {
      current = null;
      continue;
    }
    const control = /^a=control:(.*)$/.exec(line);
    if (control) {
      if (current) current.control = control[1]!.trim();
      else if (tracks.length === 0) sessionControl = control[1]!.trim();
      continue;
    }
    if (!current) continue;
    const map = /^a=rtpmap:(\d+) ([^/]+)\/(\d+)(?:\/(\d+))?/.exec(line);
    if (map && Number(map[1]) === current.payload) {
      current.codec = map[2]!.toUpperCase();
      current.clockRate = Number(map[3]);
      current.channels = Number(map[4] ?? 1);
    }
    const fmtp = /^a=fmtp:(\d+) (.*)$/.exec(line);
    if (fmtp && Number(fmtp[1]) === current.payload) {
      for (const part of fmtp[2]!.split(";")) {
        const equals = part.indexOf("=");
        if (equals > 0) current.fmtp[part.slice(0, equals).trim().toLowerCase()] = part.slice(equals + 1).trim();
      }
    }
  }
  // The payload numbers below 96 have a fixed meaning, such as 0 for PCMU and 8 for PCMA.
  for (const track of tracks) {
    if (!track.codec && track.payload === 0) Object.assign(track, { codec: "PCMU", clockRate: 8000 });
    if (!track.codec && track.payload === 8) Object.assign(track, { codec: "PCMA", clockRate: 8000 });
    track.control = resolveControl(track.control, sessionControl, base);
  }
  return tracks;
}

function resolveControl(control: string, sessionControl: string, base: string): string {
  if (/^rtsp:\/\//i.test(control)) return control;
  const root = sessionControl && sessionControl !== "*" ? new URL(sessionControl, base).href : base;
  if (!control || control === "*") return root;
  return root.endsWith("/") ? root + control : `${root}/${control}`;
}

export function parseRtp(bytes: Uint8Array): Packet | null {
  if (bytes.length < 12 || bytes[0]! >> 6 !== 2) return null;
  const hasPadding = (bytes[0]! & 0x20) !== 0;
  const hasExtension = (bytes[0]! & 0x10) !== 0;
  let at = 12 + (bytes[0]! & 0x0f) * 4;
  if (hasExtension) {
    if (bytes.length < at + 4) return null;
    at += 4 + ((bytes[at + 2]! << 8) | bytes[at + 3]!) * 4;
  }
  const end = bytes.length - (hasPadding ? bytes[bytes.length - 1]! : 0);
  if (end < at) return null;
  return {
    marker: (bytes[1]! & 0x80) !== 0,
    sequence: (bytes[2]! << 8) | bytes[3]!,
    timestamp: ((bytes[4]! << 24) | (bytes[5]! << 16) | (bytes[6]! << 8) | bytes[7]!) >>> 0,
    payload: bytes.subarray(at, end),
  };
}
