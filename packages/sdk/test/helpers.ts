import { Broker, type BrokerOptions, type Message, randomId } from "@mixion/core";
import { Hub, memoryKey } from "../src";
import { localTransport, type Transport } from "../src/transport";

const cleanUps: (() => void)[] = [];
/** Unexpected warnings fail the test that caused them, unless it clears the list. */
export const warnings: string[] = [];

/** For afterEach in each file. Here it would only work in the first file that uses this one. */
export function cleanUp(): void {
  for (const action of cleanUps.splice(0)) action();
  const found = warnings.splice(0);
  if (found.length > 0) throw new Error(`Warnings: ${found.join("\n")}`);
}

export function createBroker(options: BrokerOptions = {}): Broker {
  const broker = new Broker({ onWarning: (text) => warnings.push(text), ...options });
  cleanUps.push(() => broker.close());
  return broker;
}

export interface TestHub extends Hub {
  /** All messages to and from the broker. */
  log: Message[];
  /** Breaks the connection, as a network would. */
  disconnect(): void;
}

export function connect(broker: Broker | (() => Broker), uid = `test-${randomId()}`): TestHub {
  const log: Message[] = [];
  let close = (): void => {};
  const transport: Transport = (handlers) => {
    const wire = localTransport(typeof broker === "function" ? broker() : broker)({
      ...handlers,
      onMessage: (message) => {
        log.push(message);
        handlers.onMessage(message);
      },
    });
    close = () => wire.close();
    return {
      ...wire,
      send: (message) => {
        log.push(message);
        wire.send(message);
      },
      close: () => wire.close(),
    };
  };
  const hub = new Hub({ uid, name: uid, keys: memoryKey() }, transport, (text) => warnings.push(text));
  cleanUps.push(() => hub.close());
  return Object.assign(hub, { log, disconnect: () => close() });
}

export async function until(condition: () => unknown, what = condition.toString()): Promise<void> {
  const end = Date.now() + 4000;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${what}`);
    await Bun.sleep(1);
  }
}

/** Long enough for messages in the same process to arrive. */
export const settle = () => Bun.sleep(5);

export async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "no error";
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}
