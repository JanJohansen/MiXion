// Something to listen to, in the Explorer or in a flow. It only works while somebody receives it:
//
//   bun examples/streams.ts

import { createHub } from "@mixion/sdk";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: "example-streams",
  name: "Streams (example)",
  wants: { share: ["example.*"] },
});

const Storyteller = await hub.defineType({
  name: "example.Storyteller",
  version: 1,
  description: "Tells the same story again and again, one word at a time",
  icon: "book-open",
  outs: {
    story: { type: "text", description: "Each sentence has a start and an end" },
    power: {
      type: "records",
      items: { type: "struct", fields: { watts: { type: "number", unit: "W" }, volts: { type: "number", unit: "V" } } },
      description: "Can be recorded",
    },
    tone: { type: "audio", description: "A tone of 440 Hz" },
  },
});
const Listener = await hub.defineType({
  name: "example.Listener",
  version: 1,
  description: "Shows the latest sentence that it has heard",
  icon: "ear",
  ins: { text: "text" },
  outs: { sentence: { type: "string", default: "" } },
});

const storyteller = await hub.share(Storyteller, { key: "storyteller", name: "Storyteller" });
const { story, power, tone } = storyteller.outs;

const SENTENCES = ["Once there was a lamp that did not want to sleep.", "So the house told it a story, and it fell asleep."];
const words = SENTENCES.flatMap((sentence) => {
  const all = sentence.split(" ");
  return all.map((word, index) => ({ text: index === 0 ? word : ` ${word}`, start: index === 0, end: index === all.length - 1 }));
});

/** Does `work` again and again, but only while somebody receives the stream. */
function whileReceived(name: string, port: typeof story | typeof power | typeof tone, ms: number, work: () => void) {
  let timer: ReturnType<typeof setInterval> | undefined;
  port.onDemand(({ active }) => {
    clearInterval(timer);
    if (active) timer = setInterval(work, ms);
    console.log(`${name} is ${active ? "on" : "off"}`);
  });
}
let at = 0;
whileReceived("The story", story, 200, () => {
  const { text, ...info } = words[at++ % words.length]!;
  story.write(text, info);
});
whileReceived("Power", power, 1000, () => power.write({ watts: 40 + Math.round(Math.random() * 20), volts: 230 }));
let moment = 0;
whileReceived("The tone", tone, 20, () => {
  // A quiet tone of 440 Hz, which a speaker can be linked to.
  const samples = Int16Array.from({ length: 480 }, () => Math.sin((2 * Math.PI * 440 * moment++) / 24_000) * 3000);
  tone.write({ sampleRate: 24_000, channels: 1, samples });
});

const listener = await hub.share(Listener, { key: "listener", name: "Listener" });
let sentence = "";
listener.ins.text.listen((text, { start, end }) => {
  sentence = start ? text : sentence + text;
  if (end) listener.outs.sentence.set(sentence);
});
