// A pretended authority, such as Let's Encrypt, on this computer. For tests.
//
//   bun authority.ts <its port> <port 80 of the home>     for the browser test

import { createHash, createPublicKey, verify } from "node:crypto";
import { makeRoot, signServerCertificate } from "../src/x509";

const DAY = 24 * 60 * 60 * 1000;

interface Signed {
  protected: string;
  payload: string;
  signature: string;
}

/** Follows RFC 8555 as strictly as the real one where we could be wrong. `checkPort` is port 80 of the home. */
export function pretend(checkPort: number, listenOn = 0) {
  const period = { from: new Date(Date.now() - DAY), until: new Date(Date.now() + 3650 * DAY) };
  const root = makeRoot({ name: "Pretended", allowed: ["example.com"], ...period });
  const nonces = new Set<string>();
  const accounts = new Map<string, Record<string, string>>();
  const state = {
    days: 90,
    /** How many days ago a certificate was made. */
    age: 1,
    accounts,
    orders: 0,
    /** Other paths that were asked for during the check, and the answers. */
    seen: [] as [string, number][],
    /** How many times a nonce is refused. */
    badNonces: 0,
    wrongName: false,
    refuse: null as null | { type: string; detail: string },
  };
  let names: string[] = [];
  let status = "pending";
  let checked = new Set<string>();
  let reads = 0;
  let certificate = "";
  let problem: object | undefined;
  const nonce = () => {
    const value = crypto.randomUUID();
    nonces.add(value);
    return value;
  };
  const server = Bun.serve({
    port: listenOn,
    hostname: "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url);
      const at = (path: string) => new URL(path, url).href;
      const answer = (body: unknown, code = 200, headers: Record<string, string> = {}) =>
        new Response(typeof body === "string" ? body : JSON.stringify(body), { status: code, headers: { "replay-nonce": nonce(), ...headers } });
      const refuse = (type: string, detail: string) => answer({ type: `urn:ietf:params:acme:error:${type}`, detail }, 400);
      if (url.pathname === "/directory") {
        return Response.json({ newNonce: at("/nonce"), newAccount: at("/account"), newOrder: at("/order"), meta: { termsOfService: "https://example.com/terms" } });
      }
      if (url.pathname === "/nonce") return answer("");

      const body = (await request.json()) as Signed;
      const head = JSON.parse(Buffer.from(body.protected, "base64url").toString());
      const jwk = url.pathname === "/account" ? head.jwk : accounts.get(head.kid);
      const key = jwk && createPublicKey({ key: jwk, format: "jwk" });
      const signature = { key, dsaEncoding: "ieee-p1363" as const };
      const isSigned = key && verify("sha256", Buffer.from(`${body.protected}.${body.payload}`), signature, Buffer.from(body.signature, "base64url"));
      if (request.headers.get("content-type") !== "application/jose+json" || head.alg !== "ES256" || head.url !== url.href || !isSigned) return refuse("malformed", "Not signed");
      if (!nonces.delete(head.nonce) || state.badNonces-- > 0) return refuse("badNonce", "Use another nonce");
      const payload = body.payload && JSON.parse(Buffer.from(body.payload, "base64url").toString());
      const thumbprint = createHash("sha256").update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })).digest("base64url");

      if (url.pathname === "/account") {
        if (payload.termsOfServiceAgreed !== true) return refuse("userActionRequired", "The terms");
        accounts.set(at(`/accounts/${thumbprint}`), jwk);
        return answer({ status: "valid" }, 201, { location: at(`/accounts/${thumbprint}`) });
      }
      const order = () => ({
        status,
        authorizations: names.map((name) => at(`/authorizations/${name}`)),
        finalize: at("/finalize"),
        ...(status === "valid" && { certificate: at("/certificate") }),
      });
      if (url.pathname === "/order") {
        if (state.refuse) return refuse(state.refuse.type, state.refuse.detail);
        state.orders++;
        [names, status, problem, checked] = [payload.identifiers.map(({ value }: { value: string }) => value), "pending", undefined, new Set()];
        return answer(order(), 201, { location: at("/orders/1") });
      }
      if (url.pathname === "/orders/1") {
        if (status === "processing" && reads++ > 1) status = "valid";
        return answer(order());
      }
      const name = url.pathname.split("/").at(-1)!;
      if (url.pathname.startsWith("/authorizations/")) {
        const result = problem ? "invalid" : checked.has(name) ? "valid" : "pending";
        const challenges = [
          { type: "dns-01", url: at("/no"), token: "no" },
          { type: "http-01", url: at(`/challenges/${name}`), token: `token-${name}`, error: problem },
        ];
        return answer({ status: result, identifier: { value: name }, challenges });
      }
      if (url.pathname.startsWith("/challenges/")) {
        const home = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${checkPort}${path}`, { keepalive: false, ...init });
        const code = await (await home(`/.well-known/acme-challenge/token-${name}`, { headers: { host: name } })).text();
        for (const path of ["/", "/mixion.json", "/.well-known/acme-challenge/", "/.well-known/acme-challenge/other", "/.well-known/acme-challenge/../../x"]) {
          state.seen.push([path, (await home(path)).status]);
        }
        if (code !== `token-${name}.${thumbprint}`) problem = { type: "urn:ietf:params:acme:error:unauthorized", detail: `It answered "${code}"` };
        else if (checked.add(name).size === names.length) status = "ready";
        return answer({ status: "processing" });
      }
      if (url.pathname === "/finalize") {
        const csr = Buffer.from(payload.csr, "base64url");
        const start = csr.indexOf(Buffer.from("3059301306072a8648ce3d0201", "hex"));
        const publicKey = createPublicKey({ key: csr.subarray(start, start + 91), type: "spki", format: "der" });
        if (!names.every((name) => csr.includes(name))) return refuse("badCSR", "Another name");
        const from = new Date(Date.now() - state.age * DAY);
        const until = new Date(from.getTime() + state.days * DAY);
        certificate = signServerCertificate(publicKey, { names: state.wrongName ? ["other.example.com"] : names, root, issuer: "Pretended", from, until });
        [status, reads] = ["processing", 0];
        return answer(order());
      }
      if (url.pathname === "/certificate") return answer(certificate + root.cert);
      return refuse("malformed", "Unknown path");
    },
  });
  return Object.assign(state, { url: `http://127.0.0.1:${server.port}/directory`, root: root.cert, stop: () => server.stop(true) });
}

if (import.meta.main) console.log(pretend(Number(process.argv[3]), Number(process.argv[2])).url);
