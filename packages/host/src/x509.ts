// Makes the two certificates of DESIGN 12.6: a root for a home, and one for its servers. It also makes
// the request for a certificate from somebody else. Neither Bun nor Node can do this, and `openssl` is
// not on every machine. Only what these need is here (RFC 5280 and 2986), with keys on the curve P-256.

import { createHash, createPublicKey, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";
import { isIPv4 } from "node:net";

/** A certificate and its key, in PEM format. */
export interface Pair {
  cert: string;
  key: string;
}

interface Period {
  from: Date;
  until: Date;
}

/**
 * A root that can only be used for web servers with these names, and those that end with them, and
 * for addresses. Addresses could be limited too, but the TLS library of Bun and others then refuses
 * all of them.
 */
export function makeRoot({ name, allowed, ...period }: Period & { name: string; allowed: string[] }): Pair {
  const keys = newKeys();
  const cert = certificate({
    ...period,
    issuer: name,
    subject: name,
    publicKey: keys.publicKey,
    signWith: keys.privateKey,
    extensions: [
      // It may sign certificates for servers, but not for other authorities.
      extension("2.5.29.19", sequence(TRUE, integer(Uint8Array.of(0))), "critical"),
      extension("2.5.29.15", bits(Uint8Array.of(0b0000_0110), 1), "critical"), // keyCertSign and cRLSign
      extension("2.5.29.37", sequence(oid(SERVER_AUTH))),
      extension("2.5.29.30", sequence(tlv(0xa0, ...allowed.map((suffix) => sequence(tlv(DNS, text(suffix)))))), "critical"),
      extension("2.5.29.14", octets(keyId(keys.publicKey))),
    ],
  });
  return { cert, key: pemOf(keys.privateKey) };
}

/** `issuer` is the name of the root. */
type ServerOptions = Period & { names: string[]; root: Pair; issuer: string };

/** A certificate for a server with these names and IPv4 addresses. */
export function makeServerCertificate(options: ServerOptions): Pair {
  const keys = newKeys();
  return { cert: signServerCertificate(keys.publicKey, options), key: pemOf(keys.privateKey) };
}

/** The same for a key that somebody else has. */
export function signServerCertificate(publicKey: KeyObject, { names, root, issuer, ...period }: ServerOptions): string {
  return certificate({
    ...period,
    issuer,
    subject: "MiXion at home", // The space tells that it is no name to look up.
    publicKey,
    signWith: root.key,
    extensions: [
      extension("2.5.29.19", sequence(), "critical"),
      extension("2.5.29.15", bits(Uint8Array.of(0b1000_0000), 7), "critical"), // digitalSignature
      extension("2.5.29.37", sequence(oid(SERVER_AUTH))),
      namesExtension(names),
      extension("2.5.29.14", octets(keyId(publicKey))),
      extension("2.5.29.35", sequence(tlv(0x80, keyId(createPublicKey(root.key))))),
    ],
  });
}

/** A new key, in PEM format. */
export function makeKey(): string {
  return pemOf(newKeys().privateKey);
}

/** Asks for a certificate for these names, and shows that we have the key. In DER format. */
export function makeRequest(names: string[], key: string): Uint8Array {
  const extensions = tlv(0x31, sequence(namesExtension(names)));
  const content = sequence(
    integer(Uint8Array.of(0)), // Version 1.
    sequence(), // Only the names below count.
    createPublicKey(key).export({ type: "spki", format: "der" }),
    tlv(0xa0, sequence(oid("1.2.840.113549.1.9.14"), extensions)),
  );
  return sequence(content, sequence(oid(ECDSA)), bits(sign("sha256", content, key), 0));
}

/** If a root with this would accept the name or address. */
export function isAllowed(allowed: string[], name: string): boolean {
  return isIPv4(name) || allowed.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));
}

const SERVER_AUTH = "1.3.6.1.5.5.7.3.1";
/** With SHA-256. */
const ECDSA = "1.2.840.10045.4.3.2";
/** Kinds of names in certificates. */
const DNS = 0x82;
const IP = 0x87;

function newKeys() {
  return generateKeyPairSync("ec", { namedCurve: "P-256" });
}

function pemOf(key: KeyObject): string {
  return key.export({ type: "pkcs8", format: "pem" }) as string;
}

function certificate(options: {
  issuer: string;
  subject: string;
  from: Date;
  until: Date;
  publicKey: KeyObject;
  signWith: KeyObject | string;
  extensions: Uint8Array[];
}): string {
  const { issuer, subject, from, until, publicKey, signWith, extensions } = options;
  const algorithm = sequence(oid(ECDSA));
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x40; // Never negative, and always the same length.
  const content = sequence(
    tlv(0xa0, integer(Uint8Array.of(2))), // Version 3.
    integer(serial),
    algorithm,
    nameOf(issuer),
    sequence(time(from), time(until)),
    nameOf(subject),
    publicKey.export({ type: "spki", format: "der" }),
    tlv(0xa3, sequence(...extensions)),
  );
  const der = sequence(content, algorithm, bits(sign("sha256", content, signWith), 0));
  const lines = Buffer.from(der).toString("base64").match(/.{1,64}/g)!;
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}

/** Says which key a certificate has, or was signed with. */
function keyId(key: KeyObject): Uint8Array {
  // The last 65 bytes are the key itself, for this curve.
  return createHash("sha1").update(key.export({ type: "spki", format: "der" }).subarray(-65)).digest();
}

function namesExtension(names: string[]): Uint8Array {
  return extension("2.5.29.17", sequence(...names.map((name) => (isIPv4(name) ? tlv(IP, ipBytes(name)) : tlv(DNS, text(name))))));
}

function ipBytes(address: string): Uint8Array {
  return Uint8Array.from(address.split("."), Number);
}

// DER, which is how certificates are written: a tag, the length, and the content.

function tlv(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const content = Buffer.concat(parts);
  const { length } = content;
  const size = length < 128 ? [length] : length < 256 ? [0x81, length] : [0x82, length >> 8, length & 0xff];
  return Buffer.concat([Uint8Array.of(tag, ...size), content]);
}

const TRUE = Uint8Array.of(1, 1, 0xff);

function sequence(...parts: Uint8Array[]): Uint8Array {
  return tlv(0x30, ...parts);
}

/** Only for numbers whose first bit is 0. Others would be negative. */
function integer(bytes: Uint8Array): Uint8Array {
  return tlv(0x02, bytes);
}

function octets(bytes: Uint8Array): Uint8Array {
  return tlv(0x04, bytes);
}

function bits(bytes: Uint8Array, unused: number): Uint8Array {
  return tlv(0x03, Uint8Array.of(unused), bytes);
}

function text(value: string): Uint8Array {
  return Buffer.from(value, "utf8");
}

function oid(id: string): Uint8Array {
  const [first = 0, second = 0, ...rest] = id.split(".").map(Number);
  const bytes = [first * 40 + second, ...rest].flatMap((number) => {
    const groups = [number & 0x7f];
    for (let left = number >> 7; left > 0; left >>= 7) groups.unshift((left & 0x7f) | 0x80);
    return groups;
  });
  return tlv(0x06, Uint8Array.from(bytes));
}

function nameOf(commonName: string): Uint8Array {
  return sequence(tlv(0x31, sequence(oid("2.5.4.3"), tlv(0x0c, text(commonName)))));
}

/** The year has two digits until 2049, and four after it. */
function time(date: Date): Uint8Array {
  const digits = `${date.toISOString().replace(/\.\d+Z$|[-:T]/g, "")}Z`;
  return date.getUTCFullYear() < 2050 ? tlv(0x17, text(digits.slice(2))) : tlv(0x18, text(digits));
}

function extension(id: string, content: Uint8Array, critical?: "critical"): Uint8Array {
  return sequence(oid(id), ...(critical ? [TRUE] : []), octets(content));
}
