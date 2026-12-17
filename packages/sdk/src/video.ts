// Draws the pictures of a `video` stream in a page.

import type { Picture } from "@mixion/core";

export interface VideoView {
  show(picture: Picture): void;
  /** Takes the picture away, such as when it is too old to be believed. */
  clear(): void;
  stop(): void;
}

/** Fills `area`, without changing the shape of the picture. `onShown` is called with its size. */
export function showVideo(area: HTMLElement, name: string, onShown: (width: number, height: number) => void = () => {}): VideoView {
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

  async function draw(): Promise<void> {
    if (isBusy) return;
    isBusy = true;
    while (next) {
      const { data } = next;
      const mine = round;
      next = null;
      try {
        const bitmap = await createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
        if (mine === round) {
          const { width, height } = bitmap;
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
          canvas.style.display = "block";
          onShown(width, height);
        }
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
    canvas.style.display = "none";
  };
  clear();
  return {
    show(picture) {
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
