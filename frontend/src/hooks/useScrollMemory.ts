import { useLayoutEffect, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { createEntryMemory, createScrollKeeper, entryKeyOf } from "../lib/entryMemory.mjs";

/** How far each history entry was scrolled, by the entry's key. */
const scrolled = createEntryMemory<number>();

/**
 * Returns the visitor to where they were on this page when they come back to it with the
 * Back or Forward button. `ready` is true once the page is as tall as it will be.
 *
 * The browser restores the position by itself only when the page is already that tall the
 * moment it goes back. A page that has to load its rows again is still a short skeleton
 * then, and the position is cut off (2026-12-05: back from a skill to /category/claude-skill/
 * landed at 1527px instead of 2600px). This puts it back once the rows are there. Where the
 * browser's own restoration does work it runs after this one and lands on the same position.
 *
 * A page that scrolls to the top when it opens must not do so on such a return: check
 * useNavigationType() === "POP", as CategoryPage does.
 */
export function useScrollMemory(ready: boolean): void {
  const { key } = useLocation();
  const returning = useNavigationType() === "POP";
  const [keeper] = useState(() => createScrollKeeper(scrolled));

  useLayoutEffect(() => {
    const y = keeper.settle(key, { returning, ready });
    if (y !== null) window.scrollTo(0, y);
  }, [keeper, key, returning, ready]);

  // A layout effect, so the listener is gone before the next page does its own scrolling.
  useLayoutEffect(() => {
    const record = () => keeper.record(key, entryKeyOf(window.history.state), window.scrollY);
    window.addEventListener("scroll", record, { passive: true });
    return () => window.removeEventListener("scroll", record);
  }, [keeper, key]);
}
