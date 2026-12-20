// How wide a short text is, so that a value can be as large as its tile (DESIGN 14.18). It is a little
// more than in the fonts that are used, since a value that is cut off is worse than one that is small.

const NARROW = /[.,:;'’°\s|!il1-]/;
const WIDE = /[%MWmw@Æ]/;
/** The unit is smaller, with a little space before it. */
export const UNIT_SIZE = 0.42;
export const UNIT_SPACE = 0.1;

const widthOf = (text: string): number =>
  [...text].reduce((sum, sign) => sum + (/\d/.test(sign) ? 0.62 : NARROW.test(sign) ? 0.36 : WIDE.test(sign) ? 0.95 : 0.68), 0);

/** In parts of the size of the letters. */
export const valueWidth = (text: string, unit = ""): number =>
  Math.max(0.6, widthOf(text) + (unit ? UNIT_SPACE + UNIT_SIZE * widthOf(unit) : 0));

/** Longer than this, it is something to read and not a value. */
export const LONGEST_VALUE = 14;
