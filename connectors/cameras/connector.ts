// Shares each camera in the settings, with its video and audio, which are only asked for while somebody
// watches or listens (DESIGN 14.15).

import { MAX_FRAME_BYTES, type Picture, type AudioFrame } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { H264Pictures } from "./h264";
import { addressOf, Refused, RtspSession, type Track } from "./rtsp";
import { type AudioDecoder, audioDecoderFor } from "./audio";
import { CAMERA } from "./types";

export interface CameraSettings {
  name?: string;
  address: string;
  user?: string;
  password?: string;
}

export interface Options {
  retryMs?: number;
  longestWaitMs?: number;
  /** Without a picture for this long, the camera is asked again. */
  silentMs?: number;
}

interface StreamOut<T> {
  onDemand(listener: (demand: { active: boolean }) => void): void;
  write(data: T): void;
}

interface Outs {
  video: StreamOut<Picture>;
  audio: StreamOut<AudioFrame>;
  error: { set(value: string): void };
}

export async function startConnector(
  hub: Hub,
  cameras: Record<string, CameraSettings>,
  options: Options = {},
): Promise<{ stop(): void }> {
  await hub.defineType(CAMERA);
  const all: Camera[] = [];
  for (const [id, settings] of Object.entries(cameras)) {
    const { outs } = await hub.share("cameras.Camera@1", { key: id, name: settings.name?.trim() || id });
    all.push(new Camera(outs as unknown as Outs, settings, options));
  }
  return { stop: () => all.forEach((camera) => camera.stop()) };
}

class Camera {
  readonly #outs: Outs;
  readonly #settings: CameraSettings;
  readonly #options: Required<Options>;
  readonly #wanted = { video: false, audio: false };
  #running: AbortController | null = null;
  #address: URL | null = null;

  constructor(outs: Outs, settings: CameraSettings, { retryMs = 1000, longestWaitMs = 30_000, silentMs = 10_000 }: Options) {
    this.#outs = outs;
    this.#settings = settings;
    this.#options = { retryMs, longestWaitMs, silentMs };
    try {
      this.#address = addressOf(settings.address ?? "");
      outs.error.set("");
    } catch (error) {
      outs.error.set(error instanceof TypeError ? `${settings.address || "Nothing"} is not an address` : (error as Error).message);
    }
    for (const kind of ["video", "audio"] as const) {
      outs[kind].onDemand(({ active }) => {
        this.#wanted[kind] = active;
        this.#update();
      });
    }
  }

  stop(): void {
    this.#wanted.video = this.#wanted.audio = false;
    this.#update();
  }

  #update(): void {
    const isNeeded = (this.#wanted.video || this.#wanted.audio) && this.#address !== null;
    if (isNeeded === (this.#running !== null)) return;
    this.#running?.abort();
    this.#running = isNeeded ? new AbortController() : null;
    if (this.#running) void this.#run(this.#running.signal);
  }

  async #run(signal: AbortSignal): Promise<void> {
    const { retryMs, longestWaitMs } = this.#options;
    let failures = 0;
    while (!signal.aborted) {
      try {
        await this.#watch(signal, () => (failures = 0));
      } catch (error) {
        if (signal.aborted) return;
        this.#outs.error.set((error as Error).message);
        // Trying again could lock the user in the camera.
        if (error instanceof Refused) return;
      }
      if (signal.aborted) return;
      const wait = Math.min(longestWaitMs, retryMs * 2 ** failures++);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  /** Until the connection ends. `onWorking` is called when the first picture has come. */
  async #watch(signal: AbortSignal, onWorking: () => void): Promise<void> {
    const { user = "", password = "" } = this.#settings;
    const session = await RtspSession.connect(this.#address!, { user, password }, signal);
    const ended = new Promise<Error>((resolve) => (session.onClose = resolve));
    let decoding: AudioDecoder | null = null;
    let watchdog: ReturnType<typeof setInterval> | undefined;
    try {
      const tracks = await session.describe();
      const video = tracks.find(({ kind, codec }) => kind === "video" && codec === "H264");
      if (!video) throw new Error(problemWithout(tracks));
      let lastAt = Date.now();
      let hasShown = false;
      const pictures = new H264Pictures(
        (data) => {
          lastAt = Date.now();
          if (!hasShown) {
            hasShown = true;
            onWorking();
          }
          this.#outs.video.write({ format: "h264", data });
        },
        { sprop: video.fmtp["sprop-parameter-sets"], mostBytes: MAX_FRAME_BYTES - 1024 },
      );
      await session.setUp(video, (packet) => pictures.add(packet));

      let audioError = "";
      const audio = tracks.find(({ kind }) => kind === "audio");
      if (audio) {
        const decoder = await audioDecoderFor(audio, (frame) => this.#outs.audio.write(frame));
        if ("problem" in decoder) audioError = decoder.problem;
        else {
          decoding = decoder;
          // Only decoded while somebody listens.
          await session.setUp(audio, (packet) => this.#wanted.audio && decoder.add(packet));
        }
      }
      await session.play();
      this.#outs.error.set(audioError);
      watchdog = setInterval(() => {
        if (Date.now() - lastAt > this.#options.silentMs) session.close(new Error("The camera sends no pictures"));
      }, Math.min(1000, this.#options.silentMs / 2));
      const error = await ended;
      if (!signal.aborted) throw error;
    } finally {
      clearInterval(watchdog);
      decoding?.stop();
      session.close();
    }
  }
}

function problemWithout(tracks: Track[]): string {
  const video = tracks.find(({ kind }) => kind === "video");
  if (!video) return "The camera sends no video at this address";
  if (video.codec === "H265") return "The camera sends H.265, which cannot be shown yet. Choose H.264 in its settings, or another stream";
  return `The camera sends video as ${video.codec || "something"} that cannot be shown. Choose H.264 in its settings`;
}
