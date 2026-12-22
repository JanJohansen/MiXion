import { defineNodeType } from "@mixion/sdk/node-type";

/** So many uses can wait for their turn. */
const MOST_WAITING = 50;

const Tool = defineNodeType(
  {
    name: "ai.Tool",
    version: 1,
    extends: "Tool@1",
    // A flow begins and ends with it, which is a loop. It does not run in circles, since an answer only ends a use.
    tags: ["delay"],
    description: "Lets AI agents use this flow. When one does, `used` has what it wrote, and it gets what is sent to `answer`",
    events: { used: { description: "An agent has used the tool, and waits. `text` is what it wrote", data: { text: { type: "string", description: "What the agent wrote" } } } },
    calls: { answer: { description: "The result, for the agent that waits", args: { text: { type: "string", description: "The result" } } } },
  },
  {
    label: "Tool",
    category: "AI",
    run(node) {
      // The compiler does not know what comes from the type that it extends.
      const { ins, events, calls } = node as any;
      // An answer does not tell which use it belongs to, so there is one at a time.
      const waiting: { use: string; text: string }[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      const begin = () => {
        const [first] = waiting;
        if (!first) return;
        const seconds = ins.seconds.value ?? 60;
        timer = setTimeout(() => end({ error: `The flow did not answer within ${seconds} seconds` }), seconds * 1000);
        events.used.emit({ text: first.text });
      };
      const end = (result: { text?: string; error?: string }) => {
        clearTimeout(timer);
        const first = waiting.shift();
        if (first) events.finished.emit({ use: first.use, ...result });
        begin();
      };
      calls.use.handle(({ text }: { text: string }) => {
        if (waiting.length >= MOST_WAITING) throw new Error("Too many wait for it already");
        const use = crypto.randomUUID();
        waiting.push({ use, text });
        // Whoever uses it must know the id before it is over.
        if (waiting.length === 1) setTimeout(begin);
        return { use };
      });
      calls.answer.handle(({ text }: { text: string }) => {
        if (waiting.length > 0) end({ text });
      });
      return () => clearTimeout(timer);
    },
  },
);

export default [Tool];
