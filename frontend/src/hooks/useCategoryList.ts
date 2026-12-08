import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { fetchSkills } from "../api/client";
import { createEntryMemory } from "../lib/entryMemory.mjs";
import type { PaginatedSkills } from "../types/skill";

const PAGE_SIZE = 30;

/** Lists this tab has already fetched, by category and page: going back shows one at once. */
const fetched = new Map<string, PaginatedSkills>();
/** Requests on their way, so a page asked for twice (leave while it loads, come back) is fetched once. */
const pending = new Map<string, Promise<PaginatedSkills>>();
/** How many pages each category has, from its last answer: a page that fails still needs its pagination. */
const pagesOf = new Map<string, number>();
/** The page of the list each history entry was on, so Back returns to it, not to page 1. */
const pageOfEntry = createEntryMemory<number>();

const keyOf = (slug: string | undefined, page: number) => `${slug ?? ""}:${page}`;

async function request(slug: string, page: number): Promise<PaginatedSkills> {
  const rows = await fetchSkills({
    category: slug, sort_by: "stars", sort_order: "desc", page, page_size: PAGE_SIZE,
  });
  fetched.set(keyOf(slug, page), rows);
  pagesOf.set(slug, rows.total_pages);
  return rows;
}

function loadPage(slug: string, page: number): Promise<PaginatedSkills> {
  const key = keyOf(slug, page);
  const running = pending.get(key);
  if (running) return running;
  const started = request(slug, page).finally(() => pending.delete(key));
  pending.set(key, started);
  return started;
}

type Answer = { of: string; failed: boolean };

/** Asks for one page and tells `done` whether that failed; the returned function calls it off. */
function ask(slug: string, page: number, done: (failed: boolean) => void): () => void {
  let current = true;
  loadPage(slug, page).then(
    () => current && done(false),
    (err: unknown) => {
      console.error(err);
      if (current) done(true);
    },
  );
  return () => {
    current = false;
  };
}

/** One page of a category: at once if this tab has it, else when the request answers. */
function usePageRows(slug: string | undefined, page: number) {
  const wanted = keyOf(slug, page);
  // Which request has answered, so the page draws again; a failure answers with no rows.
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!slug || fetched.has(wanted)) return;
    return ask(slug, page, (failed) => setAnswer({ of: wanted, failed }));
  }, [slug, page, wanted, attempt]);
  const retry = useCallback(() => {
    setAnswer(null);
    setAttempt((n) => n + 1);
  }, []);
  const data = fetched.get(wanted) ?? null;
  const failed = !data && answer?.of === wanted && answer.failed;
  return { data, loading: !data && !failed, failed, retry };
}

export interface CategoryList {
  /** The rows of the page asked for, once they are here; null while loading or after a failure. */
  data: PaginatedSkills | null;
  loading: boolean;
  /** The request failed; `retry` asks again. Not the same as a category with no skills. */
  failed: boolean;
  retry: () => void;
  page: number;
  setPage: (page: number) => void;
  /** How many pages the category has, as far as this tab has been told (0 when it has not). */
  totalPages: number;
  /** Nothing has been fetched in this tab yet: the visitor has just landed on this page. */
  firstLoad: boolean;
}

/**
 * One page of a category's skills, most starred first. Use it in a component keyed by the
 * history entry (CategoryPage does), so each entry starts on the page it last showed.
 */
export function useCategoryList(slug: string | undefined): CategoryList {
  const { key } = useLocation();
  const [page, setPageState] = useState(() => pageOfEntry.get(key) ?? 1);
  const setPage = useCallback(
    (next: number) => {
      pageOfEntry.set(key, next);
      setPageState(next);
      window.scrollTo(0, 0);
    },
    [key],
  );
  const rows = usePageRows(slug, page);
  const totalPages = rows.data?.total_pages ?? pagesOf.get(slug ?? "") ?? 0;
  return { ...rows, page, setPage, totalPages, firstLoad: fetched.size === 0 };
}
