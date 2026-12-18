// Pocket often loses the first word if its sample begins with speech at once (DESIGN 14.12).

export interface Samples {
  samples: Float32Array;
  sampleRate: number;
}

/** From the beginning to the first word. */
const SILENCE_MS = 350;
/** What is kept before the first word, since it can begin softly. */
const BEFORE_MS = 30;
/** It comes out of the silence without a click. */
const FADE_MS = 5;

export function startWithSilence({ samples, sampleRate }: Samples): Samples {
  const size = Math.round(sampleRate / 100);
  const levels = Array.from({ length: Math.floor(samples.length / size) }, (_, piece) =>
    Math.sqrt(samples.subarray(piece * size, (piece + 1) * size).reduce((sum, sample) => sum + sample ** 2, 0) / size),
  );
  const loudest = levels.reduce((most, level) => Math.max(most, level), 0);
  const isSpeech = (piece: number) => levels[piece]! > loudest / 20;
  // Two in a row, so that a click does not count.
  const first = levels.findIndex((_, piece) => piece + 1 < levels.length && isSpeech(piece) && isSpeech(piece + 1));
  if (first < 0) return { samples, sampleRate };
  const of = (ms: number) => Math.round((ms / 1000) * sampleRate);
  const from = Math.max(0, first * size - of(BEFORE_MS));
  const silence = of(SILENCE_MS) - (first * size - from);
  const made = new Float32Array(silence + samples.length - from);
  made.set(samples.subarray(from), silence);
  const fade = Math.min(of(FADE_MS), made.length - silence);
  for (let at = 0; at < fade; at++) made[silence + at]! *= at / fade;
  return { samples: made, sampleRate };
}
