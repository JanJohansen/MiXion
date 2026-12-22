import { defineNodeType } from "@mixion/sdk/node-type";

/** So many can use one tool at the same time. */
const MOST_USES = 50;

const Tool = defineNodeType(
  {
    name: "ai.Tool",
    version: 2,
    extends: "Tool@2",
    description: "Lets AI agents use this flow. When one does, `used` and `run` have what it wrote, and it gets the result of the call that `run` is linked to",
    events: {
      used: {
        description: "An agent has used the tool. It does not wait for what this starts",
        data: { text: { type: "string", description: "What the agent wrote" } },
      },
    },
    callers: {
      run: {
        description: "Fetches the result for the agent, which waits for it. Without a link, the agent is only told that the tool was used",
        args: { text: { type: "string", description: "What the agent wrote" } },
        result: { text: { type: "string", default: "", description: "The result, for the agent" } },
      },
    },
  },
  {
    label: "Tool",
    category: "AI",
    run(node) {
      // The compiler does not know what comes from the type that it extends.
      const { ins, events, calls, callers } = node as any;
      /** Ends each use that waits, with an error. */
      const waiting = new Set<(error: Error) => void>();

      calls.use.handle(async ({ text }: { text: string }) => {
        if (waiting.size >= MOST_USES) throw new Error("Too many use it already");
        const seconds = ins.seconds.value ?? 60;
        const { promise: ended, reject } = Promise.withResolvers<never>();
        waiting.add(reject);
        const timer = setTimeout(() => reject(new Error(`The flow did not answer within ${seconds} seconds`)), seconds * 1000);
        try {
          events.used.emit({ text });
          return await Promise.race([callers.run({ text }), ended]);
        } catch (error) {
          if ((error as { code?: string }).code === "not_linked") return {};
          throw error;
        } finally {
          clearTimeout(timer);
          waiting.delete(reject);
        }
      });
      return () => {
        for (const reject of waiting) reject(new Error("The flow was stopped before it answered"));
      };
    },
  },
);

export default [Tool];
