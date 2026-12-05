import { createClient, navigatorLock, type LockFunc } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

/** The browser refused the Web Locks API on this page. */
const locksRefused = (err: unknown) => err instanceof DOMException && err.name === "SecurityError";

/**
 * supabase-js takes a Web Lock around its session before every request. A browser that
 * blocks site storage refuses Web Locks as well, so there each query failed before it left
 * the browser and the page had its chrome but no data (found in review, 2026-12-05). Such a
 * browser can store no session for the lock to protect, so the request runs without one.
 * Everywhere else this is the library's own lock (navigatorLock, its default), unchanged.
 */
const lockWhereAllowed: LockFunc = async (name, acquireTimeout, fn) => {
  if (!globalThis.navigator?.locks) return fn();
  let ran = false;
  const run = () => {
    ran = true;
    return fn();
  };
  try {
    return await navigatorLock(name, acquireTimeout, run);
  } catch (err) {
    if (ran || !locksRefused(err)) throw err;
    return fn();
  }
};

export const supabase = supabaseUrl
  ? createClient(supabaseUrl, supabaseAnonKey, { auth: { lock: lockWhereAllowed } })
  : null;
