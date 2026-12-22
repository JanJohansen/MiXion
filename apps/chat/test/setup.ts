// What the tests of sessions and harnesses share: a hub in memory, the real session manager with its
// files in a temporary folder, a model provider, and harness types that do what the test says.

import { afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterRetries, type HarnessProgram, offerHarness, type SessionEntry, type Turn } from "@mixion/agent";
import { Broker, EVERYTHING, type Gate, type Identity, NOTHING, type Permissions, type Session } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { offerAgents } from "../server/agents";
import { offerAsk } from "../server/ask";
import { type Manager, type ManagerOptions, startManager } from "../server/manager";

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0).reverse()) close();
});
export const onEnd = (close: () => void) => void closing.push(close);

export async function until(condition: () => unknown | Promise<unknown>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}

export function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "mixion-sessions-"));
  onEnd(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return folder;
}

/** People have these permissions, and all other clients can do everything. */
export function gateFor(may: Record<string, Partial<Permissions>>, own: Record<string, Partial<Permissions>> = {}): Gate {
  return {
    isAgent: (id: string) => Object.hasOwn(own, id),
    permissionsOf: ({ client, agent }: Identity) => (agent ? { ...NOTHING, ...own[agent] } : may[client] ? { ...NOTHING, ...may[client] } : EVERYTHING),
    ask: () => "denied",
    enter: (session: Session) => session.admit({ client: session.uid }),
    leave: () => {},
  } as unknown as Gate;
}

interface Options {
  gate?: Gate;
  broker?: Broker;
  manager?: Partial<ManagerOptions>;
}

/** The app Chat, a model provider and a person with the client id "user". */
export async function startHouse({ gate, broker = new Broker({ onWarning: () => {}, removeAfterMs: 2000, ...(gate && { gate }) }), manager: options }: Options = {}) {
  const connect = (uid: string): Hub => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    onEnd(() => hub.close());
    return hub;
  };
  const folder = options?.folder ?? newFolder();
  const startChat = async () => {
    const hub = connect("chat");
    await offerAgents(hub);
    const manager = await startManager(hub, { folder, ...options });
    onEnd(() => manager.stop());
    await offerAsk(hub, manager, { retryMs: 30 });
    return { hub, manager };
  };
  let chat = await startChat();
  const provider = await connect("models").share("ModelProvider@1", {
    key: "server",
    outs: { url: "http://models/v1", models: { small: { name: "Small", context: 100 }, large: { name: "Large", images: true, thinking: ["off", "high"] } } },
  });
  let prepared = 0;
  let prepare = (): { isReady: boolean } | Promise<{ isReady: boolean }> => ({ isReady: true });
  provider.calls.prepare.handle(() => (prepared++, prepare()));
  const user = connect("user");
  const offer = async (program: HarnessProgram, { uid = "basic", type = "test.Harness", ...rest } = {}) => {
    const hub = connect(uid);
    await offerHarness(hub, { name: uid, type, program, saveMs: 20, retryMs: 20, ...rest });
    return hub;
  };
  const newAgent = (ins = {}, key?: string) =>
    user.create("Agent@1", { ...(key && { key }), name: "Helper", ins: { languageModel: { provider: "models/server" }, instructions: "Be kind", ...ins } as never });

  return {
    broker,
    connect,
    folder,
    user,
    provider,
    prepared: () => prepared,
    setPrepare: (next: typeof prepare) => (prepare = next),
    offer,
    newAgent,
    sessions: user.object("chat/sessions", "SessionManager@1"),
    get manager(): Manager {
      return chat.manager;
    },
    stopChat() {
      chat.manager.stop();
      chat.hub.close();
    },
    startChat: async () => void (chat = await startChat()),
    /** A harness that somebody creates, with a session of its own. */
    newHarness: async (ins = {}, { by = user, type = "test.Harness@1", ...rest } = {}) => (await by.create(type, { ins, ...rest })) as any,
    /** What is in the session of a harness now. */
    entriesOf: async (harness: any): Promise<SessionEntry[]> => {
      const session = await harness.outs.currentSession.get();
      return session ? chat.manager.entries(session) : [];
    },
  };
}

/** A harness type where the test writes the answers. */
export function manual() {
  const turns: Turn[] = [];
  const ends: { resolve(): void; reject(error: Error): void }[] = [];
  const opened: string[] = [];
  let closed = 0;
  const program: HarnessProgram = {
    open({ definition }) {
      opened.push(definition.instructions);
      return {
        run(turn) {
          turns.push(turn);
          return new Promise((resolve, reject) => ends.push({ resolve, reject }));
        },
        close: () => void closed++,
      };
    },
  };
  /** Completes a turn, when it has begun. */
  const answer = async (index: number, text: string) => {
    await until(() => turns.length > index);
    turns[index]!.answer.text(text);
    ends[index]!.resolve();
  };
  return { program, turns, ends, opened, answer, closed: () => closed };
}

/** A harness type that does the same for each turn. */
export const acting = (run: (turn: Turn) => Promise<unknown>): HarnessProgram => ({ open: () => ({ run: async (turn) => void (await run(turn)) }) });

/** The entries as short texts, without what a retry has replaced. */
export function told(entries: readonly SessionEntry[]): string[] {
  return afterRetries(entries).flatMap(({ message, answer, toolCall, toolResult, approvalRequest, question, reply, summary, error }) => {
    if (message) return [`message ${message.text}`];
    if (answer) return [[`answer ${answer.text}`, answer.thinking && `(${answer.thinking})`, answer.isStopped && "stopped"].filter(Boolean).join(" ")];
    if (toolCall) return [`call ${toolCall.title}`];
    if (toolResult) return [`${toolResult.isError ? "failed" : "result"} ${toolResult.text}`];
    if (approvalRequest) return [`approval ${approvalRequest.title}`];
    if (question) return [`question ${question.title}`];
    if (reply) return [`reply ${reply.answer}`];
    if (summary) return [`summary ${summary.text}`];
    return error !== undefined ? [`error ${error}`] : [];
  });
}
