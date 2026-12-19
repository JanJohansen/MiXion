// Asks an authority such as Let's Encrypt for a certificate (RFC 8555). Only what the HTTP-01 method
// needs is here: the authority reads a code from port 80 of each name, to see that we have it.

import { createHash, createPrivateKey, createPublicKey, type KeyObject, sign } from "node:crypto";

export interface AcmeOptions {
  /** The address of the authority's directory. */
  server: string;
  names: string[];
  /** In PEM format, on the curve P-256. The authority knows us by it. */
  accountKey: string;
  /** A certificate request for the names, as `makeRequest` gives it. */
  request: Uint8Array;
  /** If the terms of the authority are accepted. They are at this address. */
  agree: (terms: string) => boolean;
  /** What to answer at `/.well-known/acme-challenge/<token>`. It is filled in here. */
  answers: Map<string, string>;
  /** For tests: how long to wait between questions. */
  pauseMs?: number;
}

/** What the authority says is wrong. `kind` is such as "connection" or "rateLimited". */
export class AcmeError extends Error {
  constructor(
    readonly kind: string,
    detail: string,
  ) {
    super(detail);
  }
}

interface Problem {
  type?: string;
  detail?: string;
  subproblems?: Problem[];
}
interface Directory {
  newNonce: string;
  newAccount: string;
  newOrder: string;
  meta?: { termsOfService?: string };
}
interface Order {
  status: string;
  authorizations: string[];
  finalize: string;
  certificate?: string;
  error?: Problem;
}
interface Authorization {
  status: string;
  identifier: { value: string };
  challenges: { type: string; url: string; token: string; error?: Problem }[];
}

const ANSWER_MS = 30_000;
/** How long the authority may take for one step. */
const STEP_MS = 120_000;

/** The certificate with those that it depends on, in PEM format. */
export async function askForCertificate(options: AcmeOptions): Promise<string> {
  const { server, names, request, agree, answers, pauseMs = 1000 } = options;
  const directory = (await (await reach(server)).json()) as Directory;
  const terms = directory.meta?.termsOfService;
  if (terms && !agree(terms)) throw new AcmeError("terms", "The terms were not accepted");

  const account = new Account(createPrivateKey(options.accountKey), directory);
  await account.open();
  const ordered = await account.ask(directory.newOrder, { identifiers: names.map((value) => ({ type: "dns", value })) });
  const orderUrl = ordered.headers.get("location")!;
  const order = (await ordered.json()) as Order;

  for (const url of order.authorizations) {
    const read = () => account.read<Authorization>(url);
    const asked = (await read()).value;
    if (asked.status === "valid") continue; // It was checked a short time ago.
    const challenge = asked.challenges.find(({ type }) => type === "http-01");
    if (!challenge) throw new AcmeError("unsupported", `${asked.identifier.value} cannot be checked through port 80`);
    answers.set(challenge.token, `${challenge.token}.${account.thumbprint}`);
    try {
      await account.ask(challenge.url, {});
      const { status, challenges } = await until(read, ({ status }) => status !== "pending", pauseMs);
      if (status !== "valid") throw errorOf(challenges.find(({ error }) => error)?.error, `${asked.identifier.value} was refused`);
    } finally {
      answers.delete(challenge.token);
    }
  }

  const readOrder = () => account.read<Order>(orderUrl);
  await until(readOrder, ({ status }) => status !== "pending", pauseMs);
  await account.ask(order.finalize, { csr: Buffer.from(request).toString("base64url") });
  const done = await until(readOrder, ({ status }) => status !== "processing" && status !== "ready", pauseMs);
  if (done.status !== "valid" || !done.certificate) throw errorOf(done.error, "The certificate was refused");
  return (await account.ask(done.certificate)).text();
}

class Account {
  readonly thumbprint: string;
  #nonce: string | null = null;
  /** The address of the account, once it is known. */
  #id: string | null = null;
  readonly #jwk: Record<string, string>;

  constructor(
    readonly key: KeyObject,
    readonly directory: Directory,
  ) {
    const { crv, kty, x, y } = createPublicKey(key).export({ format: "jwk" });
    this.#jwk = { crv: crv!, kty: kty!, x: x!, y: y! }; // The order matters for the thumbprint.
    this.thumbprint = createHash("sha256").update(JSON.stringify(this.#jwk)).digest("base64url");
  }

  /** Makes the account, or finds it, if this key has one. */
  async open(): Promise<void> {
    const answer = await this.ask(this.directory.newAccount, { termsOfServiceAgreed: true });
    this.#id = answer.headers.get("location");
  }

  async read<T>(url: string): Promise<{ value: T; waitMs: number }> {
    const answer = await this.ask(url);
    return { value: (await answer.json()) as T, waitMs: Number(answer.headers.get("retry-after")) * 1000 || 0 };
  }

  /** Every question is signed, also those that only read something, which have no content. */
  async ask(url: string, content?: object): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      const nonce = this.#nonce ?? (await reach(this.directory.newNonce, { method: "HEAD" })).headers.get("replay-nonce");
      const header = { alg: "ES256", nonce, url, ...(this.#id ? { kid: this.#id } : { jwk: this.#jwk }) };
      const head = base64(JSON.stringify(header));
      const payload = content ? base64(JSON.stringify(content)) : "";
      const signature = sign("sha256", Buffer.from(`${head}.${payload}`), { key: this.key, dsaEncoding: "ieee-p1363" });
      const answer = await fetchFrom(url, {
        method: "POST",
        headers: { "content-type": "application/jose+json" },
        body: JSON.stringify({ protected: head, payload, signature: signature.toString("base64url") }),
      });
      this.#nonce = answer.headers.get("replay-nonce");
      if (answer.ok) return answer;
      const error = await refusal(answer);
      // It only accepts a nonce once, and for a while.
      if (error.kind !== "badNonce" || attempt === 5) throw error;
    }
  }
}

async function until<T>(read: () => Promise<{ value: T; waitMs: number }>, isDone: (value: T) => boolean, pauseMs: number): Promise<T> {
  const end = Date.now() + STEP_MS;
  while (true) {
    const { value, waitMs } = await read();
    if (isDone(value)) return value;
    if (Date.now() > end) throw new AcmeError("timeout", "The authority did not finish in time");
    await new Promise((done) => setTimeout(done, Math.min(Math.max(waitMs, pauseMs), 10_000)));
  }
}

async function reach(url: string, init?: RequestInit): Promise<Response> {
  const answer = await fetchFrom(url, init);
  if (!answer.ok) throw await refusal(answer);
  return answer;
}

async function fetchFrom(url: string, { headers, ...init }: RequestInit = {}): Promise<Response> {
  const all = { "user-agent": "MiXion", ...(headers as Record<string, string>) };
  try {
    return await fetch(url, { ...init, headers: all, signal: AbortSignal.timeout(ANSWER_MS) });
  } catch (error) {
    throw new AcmeError("offline", `${new URL(url).host} did not answer: ${(error as Error).message}`);
  }
}

async function refusal(answer: Response): Promise<AcmeError> {
  const problem = (await answer.json().catch(() => ({}))) as Problem;
  return errorOf(problem, `${new URL(answer.url).host} answered with ${answer.status}`);
}

function errorOf(problem: Problem | undefined, otherwise: string): AcmeError {
  const details = [problem?.detail ?? otherwise, ...(problem?.subproblems ?? []).map(({ detail }) => detail)];
  return new AcmeError(problem?.type?.split(":").at(-1) ?? "unknown", details.filter(Boolean).join(". "));
}

function base64(text: string): string {
  return Buffer.from(text).toString("base64url");
}
