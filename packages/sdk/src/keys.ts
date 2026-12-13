// Where a program keeps the key that the hub gives it when it is approved (DESIGN 12.1).

export interface KeyStore {
  get(): string | null;
  set(key: string): void;
  /** Calls `listener` if another page in the same browser gets the key. */
  onChange?(listener: () => void): void;
}

/** For programs that get their key when they start, and for tests. */
export function memoryKey(key: string | null = null): KeyStore {
  return { get: () => key, set: (newKey) => void (key = newKey) };
}

/** Browsers keep the key in localStorage. Other programs keep it in a file. */
export function storedKey(url: string, uid: string): KeyStore {
  if (typeof localStorage !== "undefined" && typeof window !== "undefined") {
    return browserKey(`mixion.key ${url} ${uid}`);
  }
  return typeof process === "undefined" ? memoryKey() : fileKey(url, uid);
}

function browserKey(name: string): KeyStore {
  return {
    get: () => localStorage.getItem(name),
    set: (key) => localStorage.setItem(name, key),
    onChange: (listener) => {
      addEventListener("storage", (event) => {
        const { key, newValue } = event as Event & { key: string | null; newValue: string | null };
        if (key === name && newValue) listener();
      });
    },
  };
}

function fileKey(url: string, uid: string): KeyStore {
  // Not imported, so that this file also works in a browser.
  const { mkdirSync, readFileSync, writeFileSync } = process.getBuiltinModule("node:fs");
  const { dirname, join } = process.getBuiltinModule("node:path");
  const { homedir } = process.getBuiltinModule("node:os");
  const folder = process.env.MIXION_KEYS ?? join(homedir(), ".mixion", "keys");
  const file = join(folder, fileName(new URL(url).host), fileName(uid));
  return {
    get: () => {
      try {
        return readFileSync(file, "utf8").trim() || null;
      } catch {
        return null;
      }
    },
    set: (key) => {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, `${key}\n`, { mode: 0o600 });
    },
  };
}

/** A uid may contain ":", which Windows does not allow in the name of a file. */
function fileName(text: string): string {
  return encodeURIComponent(text);
}
