// The pictures of a camera, for as long as somebody watches (DESIGN 14.5). Home Assistant asks the
// camera for each of them, and tells no address that others could use.

import { MAX_FRAME_BYTES } from "@mixion/core";
import { httpAddress, Refused } from "./connection";

export type TakePicture = (signal: AbortSignal) => Promise<Uint8Array>;

interface Out {
  onDemand(listener: (demand: { active: boolean }) => void): void;
  write(picture: { format: "jpeg"; data: Uint8Array }): void;
}

/** From the start of one picture to the start of the next. Many cameras need longer than this. */
const LEAST_MS = 200;
const RETRY_MS = 1000;
const LONGEST_WAIT = 30_000;
const TIMEOUT_MS = 15_000;

export async function takePicture(
  { url, token }: { url: string; token: string },
  id: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const response = await fetch(`${httpAddress(url)}/camera_proxy/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token.trim()}` },
    // The token is only for the address that somebody has written.
    redirect: "error",
    signal,
  });
  if (response.status === 401 || response.status === 403) throw new Refused("Home Assistant does not allow this user to see it");
  if (!response.ok) throw new Error(`Home Assistant gets no picture from it (${response.status})`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data[0] !== 0xff || data[1] !== 0xd8) throw new Error("Its pictures are not JPEG");
  if (data.length > MAX_FRAME_BYTES - 1024) throw new Error("Its pictures are too large");
  return data;
}

export class Pictures {
  readonly #out: Out;
  readonly #tell: (problem: string) => void;
  readonly #take: TakePicture;
  #isWanted = false;
  #isLive = false;
  #running: AbortController | null = null;

  constructor(out: unknown, tell: (problem: string) => void, take: TakePicture) {
    this.#out = out as Out;
    this.#tell = tell;
    this.#take = take;
    this.#out.onDemand(({ active }) => {
      this.#isWanted = active;
      this.#update();
    });
  }

  /** Without a connection, or if the camera cannot be reached, nothing is asked for. */
  setLive(isLive: boolean): void {
    if (isLive === this.#isLive) return;
    this.#isLive = isLive;
    this.#tell(isLive ? "" : "Home Assistant cannot reach it");
    this.#update();
  }

  stop(): void {
    this.#isWanted = false;
    this.#update();
  }

  #update(): void {
    const isNeeded = this.#isWanted && this.#isLive;
    if (isNeeded === (this.#running !== null)) return;
    this.#running?.abort();
    this.#running = isNeeded ? new AbortController() : null;
    if (this.#running) void this.#run(this.#running.signal);
  }

  async #run(signal: AbortSignal): Promise<void> {
    let failures = 0;
    while (!signal.aborted) {
      const begun = Date.now();
      let wait: number;
      try {
        const data = await this.#take(AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]));
        if (signal.aborted) return;
        this.#out.write({ format: "jpeg", data });
        this.#tell("");
        failures = 0;
        wait = LEAST_MS - (Date.now() - begun);
      } catch (error) {
        if (signal.aborted) return;
        const { name, message } = error as Error;
        this.#tell(name === "TimeoutError" ? "The picture did not come in time" : message);
        // Trying again could get the address of this machine blocked.
        if (error instanceof Refused) return;
        wait = Math.min(LONGEST_WAIT, RETRY_MS * 2 ** failures++);
      }
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait)));
    }
  }
}
