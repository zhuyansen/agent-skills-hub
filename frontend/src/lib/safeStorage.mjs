/**
 * Browser storage that cannot break the page.
 *
 * Reading `window.localStorage` throws a SecurityError where site data is blocked: Chrome or
 * Safari set to block all cookies, Brave's strict shields, a sandboxed iframe. ThemeProvider and
 * I18nProvider read it while rendering, so for such a visitor every SPA page was only the error
 * screen ("Something went wrong: Access is denied for this document"), and its "Try Again" could
 * never work (reproduced 2026-12-05 on /, /category/claude-skill/ and /pro/). In the 14 days
 * before, about 45 people clicked "Try Again" on that screen (PostHog); how many of them were
 * this case is not known, since the screen reported nothing.
 *
 * installStorageFallback() gives such a window an in-memory Storage, so a read of
 * window.localStorage, ours or a library's, gets a store that works until the page is left or
 * reloaded. readStored / writeStored / removeStored are for code that runs while rendering:
 * they never throw, whatever the window does.
 *
 * It does not make such a browser a normal one. Chromium refuses Web Locks wherever it refuses
 * storage, which stopped every database request until lib/supabase.ts learned to go without
 * the lock; and whatever relied on storage surviving a reload must ask isMemoryStorage()
 * (lib/chunkReload.mjs does).
 */

const memoryStorages = new WeakSet();

/** A Storage that lives in memory: same methods, gone when the page is left or reloaded. */
export function createMemoryStorage() {
  const items = new Map();
  const storage = {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => (items.has(String(key)) ? items.get(String(key)) : null),
    setItem: (key, value) => void items.set(String(key), String(value)),
    removeItem: (key) => void items.delete(String(key)),
    clear: () => items.clear(),
  };
  memoryStorages.add(storage);
  return storage;
}

/** Whether this storage is the in-memory stand-in: it forgets everything on a reload. */
export const isMemoryStorage = (storage) => memoryStorages.has(storage);

const KINDS = ["localStorage", "sessionStorage"];

/**
 * Replace each storage the window refuses to hand over with an in-memory one.
 * Returns the kinds it replaced. A window that will not let the property be redefined keeps
 * throwing, which readStored and its siblings still absorb.
 */
export function installStorageFallback(win = globalThis.window) {
  const replaced = [];
  if (!win) return replaced;
  for (const kind of KINDS) {
    try {
      win[kind].getItem("ash:probe");
    } catch {
      try {
        Object.defineProperty(win, kind, { configurable: true, value: createMemoryStorage() });
        replaced.push(kind);
      } catch {
        // not redefinable here: the guarded helpers below still keep our own reads from throwing
      }
    }
  }
  return replaced;
}

/** The stored value, or null when there is none or the storage cannot be read. */
export function readStored(key, kind = "localStorage", win = globalThis.window) {
  try {
    return win[kind].getItem(key);
  } catch {
    return null;
  }
}

/** Store a value. False when the storage is blocked or full: the page goes on without it. */
export function writeStored(key, value, kind = "localStorage", win = globalThis.window) {
  try {
    win[kind].setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStored(key, kind = "localStorage", win = globalThis.window) {
  try {
    win[kind].removeItem(key);
    return true;
  } catch {
    return false;
  }
}
