// A clock that goes as fast as a check wants, so that "off after two minutes" takes no time to try.
// While it is there, it replaces the timers and the date of the whole process.

type Run = (...args: unknown[]) => unknown;
interface Waiting {
  due: number;
  every: number | null;
  run: () => unknown;
}

const real = { Date, setTimeout, setInterval, clearTimeout, clearInterval };
/** How many rounds of the event loop everything that a timer starts may take. */
const ROUNDS = 8;

export class PretendedClock {
  readonly #waiting = new Map<unknown, Waiting>();
  #now: number;

  constructor(start: Date) {
    this.#now = start.getTime();
    const now = () => this.#now;
    const PretendedDate = class extends real.Date {
      constructor(...args: unknown[]) {
        super(...((args.length > 0 ? args : [now()]) as [number]));
      }
      static override now = now;
    };
    const wait = (isRepeated: boolean) =>
      (run: Run, ms = 0, ...args: unknown[]) => {
        const after = Math.max(1, Number(ms) || 0);
        const timer = { ref: () => timer, unref: () => timer, hasRef: () => true };
        this.#waiting.set(timer, { due: this.#now + after, every: isRepeated ? after : null, run: () => run(...args) });
        return timer;
      };
    const clear = (timer: unknown) => {
      // One from before the clock was there is a real one.
      if (!this.#waiting.delete(timer)) real.clearTimeout(timer as Timer);
    };
    Object.assign(globalThis, {
      Date: PretendedDate,
      setTimeout: wait(false),
      setInterval: wait(true),
      clearTimeout: clear,
      clearInterval: clear,
    });
  }

  /** Until everything that has begun is done, without any time passing. */
  async settle(): Promise<void> {
    for (let round = 0; round < ROUNDS; round++) await new Promise((resolve) => setImmediate(resolve));
  }

  async pass(ms: number): Promise<void> {
    const end = this.#now + ms;
    await this.settle();
    for (;;) {
      let first: [unknown, Waiting] | undefined;
      for (const entry of this.#waiting) if (entry[1].due <= end && (!first || entry[1].due < first[1].due)) first = entry;
      if (!first) break;
      const [timer, waiting] = first;
      this.#now = Math.max(this.#now, waiting.due);
      if (waiting.every === null) this.#waiting.delete(timer);
      else waiting.due += waiting.every;
      waiting.run();
      await this.settle();
    }
    this.#now = end;
  }

  /** Until the clock on the wall says this the next time, such as "22:00". */
  async passUntil(time: string): Promise<void> {
    const [hours, minutes] = time.split(":").map(Number);
    const then = new Date(this.#now);
    then.setHours(hours!, minutes!, 0, 0);
    if (then.getTime() <= this.#now) then.setDate(then.getDate() + 1);
    await this.pass(then.getTime() - this.#now);
  }

  close(): void {
    Object.assign(globalThis, real);
    this.#waiting.clear();
  }
}

type Timer = ReturnType<typeof setTimeout>;
