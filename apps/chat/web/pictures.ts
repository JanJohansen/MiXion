// Pictures for a question. They are made smaller here, since a call can have at most 1 MB.

import { onScopeDispose, shallowRef } from "vue";

export interface Draft {
  id: number;
  /** For showing it. */
  url: string;
  picture: ImageBitmap;
}

export const MOST_PICTURES = 4;
/** In base64, for all of them together. The rest is for the text. */
const MOST_LETTERS = 900_000;
/** Models make larger ones smaller themselves. */
const SIDES = [1568, 1280, 1024, 768, 512, 320];
const QUALITIES = [0.85, 0.7, 0.5];
let nextId = 0;

export const picturesIn = (data: DataTransfer | null): File[] => [...(data?.files ?? [])].filter(({ type }) => type.startsWith("image/"));

export function useDrafts() {
  const drafts = shallowRef<Draft[]>([]);
  const forget = (gone: readonly Draft[]) => {
    for (const { url, picture } of gone) {
      URL.revokeObjectURL(url);
      picture.close();
    }
  };
  const remove = (gone: readonly Draft[]) => {
    drafts.value = drafts.value.filter((draft) => !gone.includes(draft));
    forget(gone);
  };
  onScopeDispose(() => forget(drafts.value));

  return {
    drafts,
    remove,
    async add(files: readonly File[]): Promise<void> {
      for (const file of files) {
        if (drafts.value.length >= MOST_PICTURES) throw new Error(`At most ${MOST_PICTURES} pictures can be sent at a time`);
        const picture = await createImageBitmap(file).catch(() => {
          throw new Error(`This browser cannot read ${file.name || "the picture"}`);
        });
        drafts.value = [...drafts.value, { id: ++nextId, url: URL.createObjectURL(file), picture }];
      }
    },
    /** Sends those that are here now, and forgets them if that went well. */
    async sendWith<T>(send: (pictures: { data: string }[]) => Promise<T>): Promise<T> {
      const sent = drafts.value;
      const most = MOST_LETTERS / Math.max(1, sent.length);
      const result = await send(await Promise.all(sent.map(async ({ picture }) => ({ data: await shrink(picture, most) }))));
      remove(sent);
      return result;
    },
  };
}

async function shrink(picture: ImageBitmap, mostLetters: number): Promise<string> {
  for (const side of SIDES) {
    const scale = Math.min(1, side / Math.max(picture.width, picture.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)));
    const context = canvas.getContext("2d")!;
    // A JPEG cannot be transparent, and would be black there.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    for (const quality of QUALITIES) {
      const data = await toBase64(await canvas.convertToBlob({ type: "image/jpeg", quality }));
      if (data.length <= mostLetters) return data;
    }
  }
  throw new Error("The picture is too large");
}

const toBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
