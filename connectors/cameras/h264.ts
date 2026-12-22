// Puts the pictures of H.264 together from RTP packets (RFC 6184), as one frame each with start codes
// (DESIGN 13.3). A picture that misses a part is left out, until one comes that does not need the ones
// before.

import type { Packet } from "./rtsp";

const START = Uint8Array.of(0, 0, 0, 1);
const [IDR, SPS, PPS, STAP_A, FU_A] = [5, 7, 8, 24, 28];

export class H264Pictures {
  readonly #onPicture: (data: Uint8Array) => void;
  readonly #mostBytes: number;
  #parts: Uint8Array[] = [];
  #timestamp: number | null = null;
  #fragment: Uint8Array[] | null = null;
  #sequence: number | null = null;
  /** Until a picture comes that does not need the ones before. */
  #isWaiting = true;
  #isDamaged = false;
  #sps: Uint8Array | null = null;
  #pps: Uint8Array | null = null;

  /** `sprop` is the SPS and PPS that the camera may tell before it sends anything. */
  constructor(onPicture: (data: Uint8Array) => void, { sprop = "", mostBytes = 4 * 1024 * 1024 } = {}) {
    this.#onPicture = onPicture;
    this.#mostBytes = mostBytes;
    for (const part of sprop.split(",").filter(Boolean)) {
      try {
        this.#remember(Uint8Array.from(Buffer.from(part, "base64")));
      } catch {
        // Then they come with the pictures.
      }
    }
  }

  add({ marker, sequence, timestamp, payload }: Packet): void {
    const isGap = this.#sequence !== null && sequence !== ((this.#sequence + 1) & 0xffff);
    this.#sequence = sequence;
    // A new time means a new picture, also if the end of the one before was lost. What was lost can
    // belong to either of them.
    if (this.#timestamp !== null && timestamp !== this.#timestamp && this.#parts.length > 0) {
      if (isGap) this.#isDamaged = true;
      this.#finish();
    }
    if (isGap) this.#lose();
    this.#timestamp = timestamp;
    if (payload.length === 0) return;
    const type = payload[0]! & 0x1f;
    if (type >= 1 && type <= 23) this.#add(payload);
    else if (type === STAP_A) {
      for (let at = 1; at + 2 <= payload.length; ) {
        const size = (payload[at]! << 8) | payload[at + 1]!;
        if (at + 2 + size > payload.length) return this.#lose();
        this.#add(payload.subarray(at + 2, at + 2 + size));
        at += 2 + size;
      }
    } else if (type === FU_A && payload.length > 2) {
      const [indicator, header] = [payload[0]!, payload[1]!];
      const isFirst = (header & 0x80) !== 0;
      const isLast = (header & 0x40) !== 0;
      if (isFirst) this.#fragment = [Uint8Array.of((indicator & 0xe0) | (header & 0x1f))];
      if (!this.#fragment) return;
      this.#fragment.push(payload.slice(2));
      if (isLast) {
        this.#add(join(this.#fragment));
        this.#fragment = null;
      }
    }
    // Other kinds, such as FU-B, are not sent by cameras in the usual mode.
    if (marker) this.#finish();
  }

  #add(part: Uint8Array): void {
    this.#remember(part);
    this.#parts.push(part.slice());
  }

  #remember(part: Uint8Array): void {
    const type = part[0]! & 0x1f;
    if (type === SPS) this.#sps = part.slice();
    if (type === PPS) this.#pps = part.slice();
  }

  #lose(): void {
    this.#isDamaged = true;
    this.#fragment = null;
  }

  #finish(): void {
    const parts = this.#parts;
    const isDamaged = this.#isDamaged || this.#fragment !== null;
    [this.#parts, this.#fragment, this.#isDamaged] = [[], null, false];
    const types = parts.map((part) => part[0]! & 0x1f);
    const isWhole = types.includes(IDR);
    if (isDamaged) return void (this.#isWaiting = true);
    if (isWhole) this.#isWaiting = false;
    if (this.#isWaiting || !types.some((type) => type >= 1 && type <= 5)) return;
    // Whoever begins here needs the SPS and the PPS before it.
    if (isWhole && !types.includes(PPS) && this.#pps) parts.unshift(this.#pps);
    if (isWhole && !types.includes(SPS) && this.#sps) parts.unshift(this.#sps);
    const size = parts.reduce((sum, part) => sum + START.length + part.length, 0);
    if (size > this.#mostBytes) return void (this.#isWaiting = true);
    const data = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      data.set(START, at);
      data.set(part, at + START.length);
      at += START.length + part.length;
    }
    this.#onPicture(data);
  }
}

function join(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
