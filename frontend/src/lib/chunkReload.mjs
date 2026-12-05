/**
 * A tab older than the last deploy asks for a lazy chunk that is gone (each deploy replaces
 * /assets/* and the site deploys several times a day). One reload fetches the new
 * index.html; a second failure within RELOAD_WINDOW_MS shows the error instead of reloading
 * again, and sessionStorage is what remembers the first across the reload.
 *
 * So storage that cannot remember means no reload at all: where it is blocked, and where
 * safeStorage.mjs put an in-memory stand-in in its place. That stand-in is empty again after
 * every reload, and with it a chunk that stays missing reloaded the page without end
 * (found in review, 2026-12-05).
 *
 * Test: node --test scripts/chunk-reload.test.mjs
 */
import { isMemoryStorage } from "./safeStorage.mjs";

const KEY = "ash:chunk-reload-at";
export const RELOAD_WINDOW_MS = 30_000;

/**
 * Whether to reload now; a yes is written down so the next one within the window is a no.
 * `getStorage` returns the tab's sessionStorage and may throw.
 */
export function shouldReloadForMissingChunk(getStorage, now = Date.now()) {
  try {
    const storage = getStorage();
    if (!storage || isMemoryStorage(storage)) return false;
    if (now - (Number(storage.getItem(KEY)) || 0) < RELOAD_WINDOW_MS) return false;
    storage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}
