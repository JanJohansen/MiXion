// Draws the pictures of a `video` stream in a page. JPEG pictures are drawn one at a time, and H.264
// is decoded by the browser with WebCodecs (DESIGN 13.3).

import { isWhole, type Picture } from "@mixion/core";

export interface VideoView {
  show(picture: Picture): void;
  /** Takes the picture away, such as when it is too old to be believed. */
  clear(): void;
  stop(): void;
}

/** More than this waiting to be decoded means that the browser cannot keep up. */
const MOST_WAITING = 30;

/**
 * Fills `area`, without changing the shape of the picture. `onShown` is called with its size, and
 * `onProblem` if the browser cannot show it.
 */
export function showVideo(
  area: HTMLElement,
  name: string,
  onShown: (width: number, height: number) => void = () => {},
  onProblem: (problem: string) => void = () => {},
): VideoView {
  const canvas = area.ownerDocument.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", name);
  canvas.style.cssText = "width: 100%; height: 100%; object-fit: contain";
  area.append(canvas);
  /** Only the newest one, if they come faster than they can be drawn. */
  let next: Picture | null = null;
  let isBusy = false;
  /** Goes up when what is being drawn must not be shown any more. */
  let round = 0;
  let h264: H264 | null = null;

  function paint(picture: CanvasImageSource & { width?: number; displayWidth?: number }, width: number, height: number): void {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    canvas.getContext("2d")!.drawImage(picture, 0, 0, width, height);
    canvas.style.display = "block";
    onShown(width, height);
  }

  async function draw(): Promise<void> {
    if (isBusy) return;
    isBusy = true;
    while (next) {
      const { data } = next;
      const mine = round;
      next = null;
      try {
        const bitmap = await createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
        if (mine === round) paint(bitmap, bitmap.width, bitmap.height);
        bitmap.close();
      } catch {
        // A picture can be damaged in the camera, and the next one comes soon.
      }
    }
    isBusy = false;
  }
  const clear = () => {
    round++;
    next = null;
    h264?.stop();
    h264 = null;
    canvas.style.display = "none";
  };
  clear();
  return {
    show(picture) {
      if (picture.format === "h264") {
        h264 ??= new H264((frame) => paint(frame, frame.displayWidth, frame.displayHeight), onProblem);
        return h264.decode(picture);
      }
      next = picture;
      void draw();
    },
    clear,
    stop() {
      clear();
      canvas.remove();
    },
  };
}

/** Each picture must be decoded, in order, from one that does not need the ones before. */
class H264 {
  #decoder: VideoDecoder | null = null;
  #codec = "";
  #time = 0;
  #isWaitingForWhole = true;
  #hasFailed = false;
  readonly #paint: (frame: VideoFrame) => void;
  readonly #onProblem: (problem: string) => void;

  constructor(paint: (frame: VideoFrame) => void, onProblem: (problem: string) => void) {
    this.#paint = paint;
    this.#onProblem = onProblem;
  }

  decode(picture: Picture): void {
    const isKey = isWhole(picture);
    if (this.#isWaitingForWhole && !isKey) return;
    if (this.#decoder && this.#decoder.decodeQueueSize > MOST_WAITING) return this.#begin();
    if (isKey) {
      const codec = codecOf(picture.data);
      if (codec && codec !== this.#codec) this.#configure(codec);
    }
    if (!this.#decoder || this.#decoder.state !== "configured") return;
    this.#isWaitingForWhole = false;
    // The time only has to grow. The frame is shown when it is ready.
    this.#time += 1;
    try {
      this.#decoder.decode(new EncodedVideoChunk({ type: isKey ? "key" : "delta", timestamp: this.#time, data: picture.data }));
    } catch {
      this.#begin();
    }
  }

  stop(): void {
    if (this.#decoder?.state !== "closed") this.#decoder?.close();
    this.#decoder = null;
  }

  /** Again from the next whole picture, such as after a part was lost. */
  #begin(): void {
    this.stop();
    this.#codec = "";
    this.#isWaitingForWhole = true;
  }

  #configure(codec: string): void {
    if (typeof VideoDecoder === "undefined") return this.#fail("This browser cannot show H.264");
    this.stop();
    this.#codec = codec;
    this.#decoder = new VideoDecoder({
      output: (frame) => {
        this.#paint(frame);
        frame.close();
      },
      error: () => this.#begin(),
    });
    try {
      // Without a description, the decoder expects start codes, as the stream has.
      this.#decoder.configure({ codec, optimizeForLatency: true });
    } catch {
      this.#fail(`This browser cannot show H.264 of the kind ${codec}`);
    }
  }

  #fail(problem: string): void {
    this.#begin();
    if (this.#hasFailed) return;
    this.#hasFailed = true;
    this.#onProblem(problem);
  }
}

/** Such as avc1.4d001f, from the profile and level in the SPS. */
function codecOf(data: Uint8Array): string | null {
  for (let at = 2; at < data.length - 4; at++) {
    if (data[at] === 1 && data[at - 1] === 0 && data[at - 2] === 0 && (data[at + 1]! & 0x1f) === 7) {
      const hex = (byte: number) => byte.toString(16).padStart(2, "0");
      return `avc1.${hex(data[at + 2]!)}${hex(data[at + 3]!)}${hex(data[at + 4]!)}`;
    }
  }
  return null;
}
