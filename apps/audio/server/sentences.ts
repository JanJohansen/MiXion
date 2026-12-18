// Divides a text that is still being written into pieces that can be read aloud.

/** The first piece may end at a comma after so many letters, so that the first sound comes early. */
const FIRST = 25;
/** A model becomes slower and less good with very long sentences. */
const LONGEST = 300;
const SHORTEST = 2;

/** Such as "Dr. Jones". A number can also have a dot, which is not followed by a space. */
const SHORT_FORMS = /\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|No|approx|[A-Z])\.$/;

export class Sentences {
  #text = "";
  #isInCode = false;
  #isFirst = true;

  /** Adds what has been written, and returns the pieces that are complete. */
  add(text: string): string[] {
    this.#text += text;
    return this.#take(false);
  }

  /** Everything has been written. */
  end(): string[] {
    const rest = this.#take(true);
    this.#text = "";
    this.#isInCode = false;
    this.#isFirst = true;
    return rest;
  }

  #take(isEnd: boolean): string[] {
    const found: string[] = [];
    while (this.#text) {
      const length = this.#isInCode ? this.#endOfCode(isEnd) : this.#endOfPiece(isEnd);
      if (length === 0) break;
      const piece = this.#text.slice(0, length);
      this.#text = this.#text.slice(length);
      const isCode = this.#isInCode;
      if (/^\s*```/.test(piece)) {
        this.#isInCode = !isCode;
        continue;
      }
      const spoken = isCode ? "" : speakable(piece);
      if (spoken.length < SHORTEST) continue;
      found.push(spoken);
      this.#isFirst = false;
    }
    return found;
  }

  /** Code is not read aloud. It ends with a line that begins with the same sign. */
  #endOfCode(isEnd: boolean): number {
    const line = this.#text.indexOf("\n");
    return line >= 0 ? line + 1 : isEnd ? this.#text.length : 0;
  }

  #endOfPiece(isEnd: boolean): number {
    const text = this.#text;
    if (/^\s*```/.test(text)) return this.#endOfCode(isEnd);
    for (const { index, 0: sign } of text.matchAll(/[.!?…]+["'”’)*_\]]*(?=\s)|\n+|[,;:–](?=\s)/g)) {
      const end = index + sign.length;
      if (sign.startsWith("\n")) return end;
      if (/^[,;:–]/.test(sign)) {
        if ((this.#isFirst && end >= FIRST) || end >= LONGEST) return end;
        continue;
      }
      // "1." begins a line of a list.
      const before = text.slice(0, end);
      if (SHORT_FORMS.test(before) || /(?:^|\n)\s*\d+\.$/.test(before)) continue;
      return end;
    }
    if (text.length > LONGEST) {
      const space = text.lastIndexOf(" ", LONGEST);
      return space > 0 ? space + 1 : LONGEST;
    }
    return isEnd ? text.length : 0;
  }
}

/** Takes as many pieces as can be said in one go, and at least one. Each must end with a sign, or they would be said as one sentence. */
export function together(pieces: string[], most: number): string {
  let text = "";
  while (pieces.length > 0 && (!text || text.length + pieces[0]!.length < most)) {
    const piece = pieces.shift()!;
    const isLast = pieces.length === 0;
    text += `${text && " "}${piece}${isLast || /[.!?…,;:–]["'”’)]*$/.test(piece) ? "" : "."}`;
  }
  return text;
}

/** Without what is only for the eye, since models write Markdown. */
export function speakable(text: string): string {
  return (
    text
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/(?:www\.)?([^\s/)]+)[^\s)]*/g, "$1")
      // A line in a table, or between its first line and the rest.
      .replace(/^\s*\|?[\s|:-]{3,}\|?\s*$/gm, "")
      .replace(/\|/g, ", ")
      .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, "")
      .replace(/(\*\*|__|~~|`)/g, "")
      .replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2")
      .replace(/[\p{Extended_Pictographic}\u{fe0f}\u{200d}\u{1f3fb}-\u{1f3ff}]/gu, "")
      .replace(/(\d)\s?°\s?C\b/g, "$1 degrees")
      .replace(/\s+/g, " ")
      .replace(/^[\s,]+|[\s,]+$/g, (edge) => (edge.includes(",") && text.trimEnd().endsWith(",") ? "," : ""))
      .replace(/^,/, "")
      .trim()
      // Only signs.
      .replace(/^[^\p{L}\p{N}]+$/u, "")
  );
}
