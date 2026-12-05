/**
 * What a history entry had on screen (how far down it was scrolled, which page of a list it
 * showed), so the Back and Forward buttons return to it. Kept for this tab only; the entries
 * written longest ago are dropped first.
 *
 * Test: node --test scripts/entry-memory.test.mjs
 */

const DEFAULT_LIMIT = 50;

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
