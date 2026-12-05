/**
 * What a history entry had on screen (how far down it was scrolled, which page of a list it
 * showed), so the Back and Forward buttons return to it. Kept for this tab only; the entries
 * written longest ago are dropped first.
 *
 * Test: node --test scripts/entry-memory.test.mjs
 */

const DEFAULT_LIMIT = 50;
/** What React Router calls the entry a tab opened on: it has no key in history.state. */
const FIRST_ENTRY_KEY = "default";

export function createEntryMemory(limit = DEFAULT_LIMIT) {
  const values = new Map();
  return {
    /** The value written for this entry, or null. */
    get(key) {
      return values.has(key) ? values.get(key) : null;
    },
    set(key, value) {
      values.delete(key);
      values.set(key, value);
      if (values.size > limit) values.delete(values.keys().next().value);
    },
    get size() {
      return values.size;
    },
  };
}

/**
 * The key React Router gives the entry the browser is on, from window.history.state (where
 * the router keeps it). The entry the tab opened on has `{ idx: 0 }` there and no key, and
 * useLocation() calls it "default": comparing the two without this never matched on that
 * entry, so nothing was ever written for the page a visitor landed on.
 */
export function entryKeyOf(historyState) {
  const key = typeof historyState === "object" && historyState !== null ? historyState.key : undefined;
  return typeof key === "string" ? key : FIRST_ENTRY_KEY;
}

/**
 * When one mounted page writes its scroll position and when it puts one back.
 *
 * A page opened by a link writes from the start. A page the visitor returns to (Back,
 * Forward) writes nothing until its content is as tall as it was and its position has been
 * put back: by then the browser has already cut the position off at the bottom of the
 * still-short page, and writing that would replace the position to return to.
 */
export function createScrollKeeper(memory) {
  let settled = null; // the entry whose position may now be written
  return {
    /** Call whenever the page is drawn. Returns a position to scroll to, or null. */
    settle(key, { returning, ready }) {
      if (settled === key || (returning && !ready)) return null;
      settled = key;
      return returning ? memory.get(key) : null;
    },
    /** Call on every scroll; `current` is the entry the browser is on now (entryKeyOf). */
    record(key, current, y) {
      if (settled === key && current === key) memory.set(key, y);
    },
  };
}
