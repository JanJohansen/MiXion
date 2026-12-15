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

/** Puts the pieces that come together again, and gives each message when all of it is there. */
export function messageReader(onMessage: (message: Message, bytes: Uint8Array) => void): (piece: Uint8Array) => void {
  let pieces: Uint8Array[] = [];
  let length = 0;
  return (piece) => {
    pieces.push(piece);
    length += piece.length;
    while (length >= 8) {
      // Only when there is enough, since a long recording comes in many pieces.
      if (pieces[0]!.length < 8) pieces = [join(pieces, length)];
      const view = new DataView(pieces[0]!.buffer, pieces[0]!.byteOffset, 8);
      const [text, bytes] = [view.getUint32(0, true), view.getUint32(4, true)];
      const size = 8 + text + bytes;
      if (length < size) return;
      const all = pieces.length === 1 ? pieces[0]! : join(pieces, length);
      pieces = length > size ? [all.subarray(size)] : [];
      length -= size;
      const message = JSON.parse(new TextDecoder().decode(all.subarray(8, 8 + text)));
      // A copy, since the numbers in it may have to begin at an even place.
      onMessage(message, all.slice(8 + text, size));
    }
  };
}

function join(pieces: Uint8Array[], length: number): Uint8Array {
  const all = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}
