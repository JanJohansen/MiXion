// How a connector and the program with its model talk, through the input and output of the program:
// the length of the text, the length of the bytes, the text as JSON, and the bytes. Both numbers
// have 4 bytes and are little-endian, so that a program in Python can do it too.

export type Message = { op: string; id?: number; [name: string]: unknown };

export function packMessage(message: Message, bytes: Uint8Array = new Uint8Array()): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(message));
  const packed = new Uint8Array(8 + text.length + bytes.length);
  const view = new DataView(packed.buffer);
  view.setUint32(0, text.length, true);
  view.setUint32(4, bytes.length, true);
  packed.set(text, 8);
  packed.set(bytes, 8 + text.length);
  return packed;
}

/** Puts the chunks that come together again, and gives each message when all of it is there. */
export function messageReader(onMessage: (message: Message, bytes: Uint8Array) => void): (chunk: Uint8Array) => void {
  let chunks: Uint8Array[] = [];
  let length = 0;
  return (chunk) => {
    chunks.push(chunk);
    length += chunk.length;
    while (length >= 8) {
      // Only when there is enough, since a long recording comes in many chunks.
      if (chunks[0]!.length < 8) chunks = [join(chunks, length)];
      const view = new DataView(chunks[0]!.buffer, chunks[0]!.byteOffset, 8);
      const [text, bytes] = [view.getUint32(0, true), view.getUint32(4, true)];
      const size = 8 + text + bytes;
      if (length < size) return;
      const all = chunks.length === 1 ? chunks[0]! : join(chunks, length);
      chunks = length > size ? [all.subarray(size)] : [];
      length -= size;
      const message = JSON.parse(new TextDecoder().decode(all.subarray(8, 8 + text)));
      // A copy, since the numbers in it may have to begin at an even place.
      onMessage(message, all.slice(8 + text, size));
    }
  };
}

function join(chunks: Uint8Array[], length: number): Uint8Array {
  const all = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
