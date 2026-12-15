// Whether the graphics card has room for OmniVoice.

export interface Card {
  /** In megabytes. */
  free: number;
  /** In percent. */
  busy: number;
}

/** A game or a model that works now would become slower, and so would the speech. */
const BUSY = 60;

/** Null if there is none, or if it is not from NVIDIA. */
export async function readCard(): Promise<Card | null> {
  const program = Bun.which("nvidia-smi");
  if (!program) return null;
  const child = Bun.spawn([program, "--query-gpu=memory.free,utilization.gpu", "--format=csv,noheader,nounits"], {
    stdout: "pipe",
    stderr: "ignore",
    stdin: "ignore",
    windowsHide: true,
  });
  const text = await new Response(child.stdout).text();
  return (await child.exited) === 0 ? cardIn(text) : null;
}

/** Of several cards the first, since that is the one that is used. */
export function cardIn(text: string): Card | null {
  const [free = NaN, busy = NaN] = (text.trim().split("\n")[0] ?? "").split(",").map(Number);
  return text.trim() && Number.isFinite(free) ? { free, busy: Number.isFinite(busy) ? busy : 0 } : null;
}

/** Why it should not start now, or an empty text. */
export function reasonAgainst(card: Card | null, neededGb: number): string {
  if (!card) return "No graphics card from NVIDIA was found";
  if (card.free < neededGb * 1000) {
    return `The graphics card has ${(card.free / 1000).toFixed(1)} GB of free memory, and ${neededGb} GB are needed`;
  }
  return card.busy > BUSY ? `The graphics card is busy with something else (${card.busy}%)` : "";
}
