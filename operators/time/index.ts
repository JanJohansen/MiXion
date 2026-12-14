import { defineOperator } from "@mixion/sdk/operator";

const category = "Time";
/** A computer's timer cannot wait longer than 24 days. */
const SECONDS = { type: "number", unit: "s", max: 2_000_000, setting: true } as const;

type Timeout = ReturnType<typeof setTimeout>;

const Delay = defineOperator(
  {
    name: "time.Delay",
    version: 1,
    description: "Passes on everything, but later",
    // Flows may contain a loop if it passes through an operator with this tag.
    tags: ["delay"],
    ins: { input: "$T", seconds: { ...SECONDS, min: 0.1, default: 1 } },
    outs: { output: "$T" },
  },
  {
    label: "Delay",
    category,
    run({ ins, outs }) {
      const timers = new Set<Timeout>();
      ins.input.onUpdate(() => {
        const { value, stale } = ins.input;
        const timer = setTimeout(() => {
          timers.delete(timer);
          outs.output.set(value, { stale });
        }, ins.seconds.value! * 1000);
        timers.add(timer);
      });
      return () => timers.forEach(clearTimeout);
    },
  },
);

const OffDelay = defineOperator(
  {
    name: "time.OffDelay",
    version: 1,
    description: "Turns on at once, and off when the input has been off for a time",
    ins: { input: "boolean", seconds: { ...SECONDS, min: 0, default: 60 } },
    outs: { output: "boolean" },
  },
  {
    label: "Off delay",
    category,
    run({ ins, outs }) {
      let offSince: number | null = null;
      let timer: Timeout | undefined;
      const update = () => {
        clearTimeout(timer);
        const { value, stale } = ins.input;
        const isWaiting = value === false && outs.output.value === true;
        offSince = isWaiting ? (offSince ?? Date.now()) : null;
        const remaining = offSince === null ? 0 : offSince + ins.seconds.value! * 1000 - Date.now();
        outs.output.set(remaining > 0 ? true : value, { stale });
        if (remaining > 0) timer = setTimeout(update, remaining);
      };
      ins.input.onUpdate(update);
      ins.seconds.onUpdate(update);
      update();
      return () => clearTimeout(timer);
    },
  },
);

const Timer = defineOperator(
  {
    name: "time.Timer",
    version: 1,
    description: "Runs for a time after it has been started",
    ins: {
      seconds: { ...SECONDS, min: 0.1, default: 60 },
      repeat: { type: "boolean", default: false, setting: true, description: "Start again each time it finishes" },
      autostart: { type: "boolean", default: false, setting: true, description: "Start together with the flow" },
    },
    outs: {
      running: "boolean",
      endsAt: { type: "time", label: "Ends in", default: 0, control: true, description: "When it finishes. 0 while it does not run" },
    },
    events: { finished: {} },
    calls: {
      start: { label: "Start", control: true, description: "Start, or start again from the beginning" },
      stop: { label: "Stop", control: true, description: "Stop without finishing" },
    },
  },
  {
    label: "Timer",
    category,
    run({ ins, outs, events, calls }) {
      let timer: Timeout | undefined;
      const stop = () => {
        clearTimeout(timer);
        outs.running.set(false);
        outs.endsAt.set(0);
      };
      const start = () => {
        clearTimeout(timer);
        const ms = ins.seconds.value! * 1000;
        outs.running.set(true);
        outs.endsAt.set(Math.round(Date.now() + ms));
        timer = setTimeout(() => {
          if (ins.repeat.value) start();
          else stop();
          events.finished.emit();
        }, ms);
      };
      calls.start.handle(start);
      calls.stop.handle(stop);
      if (ins.autostart.value) start();
      else stop();
      return () => clearTimeout(timer);
    },
  },
);

export default [Delay, OffDelay, Timer];
