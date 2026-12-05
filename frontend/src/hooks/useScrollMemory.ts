import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { createEntryMemory } from "../lib/entryMemory.mjs";

/** How far each history entry was scrolled, by the entry's key. */
const scrolled = createEntryMemory<number>();

/** The key of the entry the browser is on now (React Router keeps it in history.state). */
function currentEntryKey(): string | null {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null || !("key" in state)) return null;
  return typeof state.key === "string" ? state.key : null;
}

/**
 * Returns the visitor to where they were on this page when they come back to it with the
 * Back or Forward button. `ready` is true once the page is as tall as it will be.
 *
 * The browser restores the position by itself only when the page is already that tall the
 * moment it goes back; a page that loads its rows again is still a short skeleton then, and
 * the position is cut off (2026-12-05: back from a skill to /category/claude-skill/ landed at
 * 1527px instead of 2600px). Pages that scroll to the top when they open must not do so on
 * such a return: see openedByBackOrForward().
 */
export function useScrollMemory(ready: boolean): void {
  const { key } = useLocation();
  const returning = useNavigationType() === "POP";
  const restoredFor = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!ready || restoredFor.current === key) return;
    restoredFor.current = key;
    const y = returning ? scrolled.get(key) : null;
    if (y !== null) window.scrollTo(0, y);
  }, [ready, returning, key]);

  // Not before the page is ready: until then the browser's own clamped position would be
  // written over the one to return to. Nor once the browser has moved to another entry.
  useEffect(() => {
    if (!ready) return;
    const record = () => {
      if (currentEntryKey() === key) scrolled.set(key, window.scrollY);
    };
    window.addEventListener("scroll", record, { passive: true });
    return () => window.removeEventListener("scroll", record);
  }, [ready, key]);
}
