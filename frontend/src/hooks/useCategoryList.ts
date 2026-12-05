import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { fetchSkills } from "../api/client";
import { createEntryMemory } from "../lib/entryMemory.mjs";
import type { PaginatedSkills } from "../types/skill";

const PAGE_SIZE = 30;

/** Lists this tab has already fetched, by category and page: going back shows one at once. */
const fetched = new Map<string, PaginatedSkills>();
/** The page of the list each history entry was on, so Back returns to it, not to page 1. */
const pageOfEntry = createEntryMemory<number>();

const keyOf = (slug: string | undefined, page: number) => `${slug ?? ""}:${page}`;

async function loadPage(slug: string, page: number): Promise<PaginatedSkills> {
  const rows = await fetchSkills({
    category: slug, sort_by: "stars", sort_order: "desc", page, page_size: PAGE_SIZE,
  });
  fetched.set(keyOf(slug, page), rows);
  return rows;
}

/** One page of a category: at once if this tab has it, else when the request answers. */
function usePageRows(slug: string | undefined, page: number) {
  const wanted = keyOf(slug, page);
  // Which request has answered, so the page draws again; a failure answers with no rows.
  const [answered, setAnswered] = useState<{ of: string; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!slug || fetched.has(wanted)) return;
    let current = true;
    loadPage(slug, page)
      .then(() => current && setAnswered({ of: wanted, failed: false }))
      .catch((err: unknown) => {
        console.error(err);
        if (current) setAnswered({ of: wanted, failed: true });
      });
    return () => {
      current = false;
    };
  }, [slug, page, wanted, attempt]);

  const retry = useCallback(() => {
    setAnswered(null);
    setAttempt((n) => n + 1);
  }, []);
  const data = fetched.get(wanted) ?? null;
  const failed = !data && answered?.of === wanted && answered.failed;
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
  return { ...usePageRows(slug, page), page, setPage, firstLoad: fetched.size === 0 };
}
