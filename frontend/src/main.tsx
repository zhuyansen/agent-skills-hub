// First, so it runs before any other module reads storage (see lib/safeStorage.mjs).
import "./lib/installStorageFallback";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import "@fontsource-variable/inter/index.css"; // self-hosted Inter (bundled; works in CN)
import "./index.css";
import App from "./App.tsx";
import { rememberPrerenderedPage } from "./lib/prerenderedMeta";
import { registerWebMcpTools } from "./lib/webmcp";

// ── Resilience against browser translation extensions ────────────────────────
// Chrome Translate / 沉浸式翻译 (Immersive Translate) wrap and relocate text
// nodes. When React then commits a subtree swap (e.g. the newsletter form → its
// success state on subscribe) it calls removeChild/insertBefore on a node the
// extension moved → DOMException "…is not a child of this node" → the whole app
// crashes into the ErrorBoundary ("出问题了"). Soft-guard both natives to no-op
// gracefully instead of throwing. Standard React workaround (facebook/react#11538).
// The deeper fix is full Chinese i18n so users don't reach for browser translate.
if (typeof Node === "function" && Node.prototype) {
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(
    this: Node,
    child: T,
  ): T {
    if (child.parentNode !== this) return child;
    return originalRemoveChild.call(this, child) as T;
  };
  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    this: Node,
    newNode: T,
    referenceNode: Node | null,
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) return newNode;
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

// ── A tab older than the last deploy ────────────────────────────────────────
// Each deploy replaces /assets/* with newly hashed files and removes the old ones, and the
// site deploys several times a day. A tab opened before a deploy (or an index.html still in
// the browser's 10-minute cache) then asks for a lazy chunk that is gone, and the page shows
// "Failed to fetch dynamically imported module". Vite fires vite:preloadError for that;
// reload once so the browser fetches the new index.html. If it fails again within 30
// seconds, or sessionStorage is unavailable to remember the reload, let the error show
// instead of looping.
window.addEventListener("vite:preloadError", (event) => {
  const key = "ash:chunk-reload-at";
  try {
    if (Date.now() - (Number(sessionStorage.getItem(key)) || 0) < 30_000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

// Don't hydrate on static-only pages (pre-rendered at build time)
// These pages have their own HTML and don't need React
registerWebMcpTools();

const isStaticOnlyPage = window.location.pathname.startsWith("/best/");

if (!isStaticOnlyPage) {
  // index.html carries a static <meta name="description"> so non-JS crawlers
  // and og scrapers always see one. Once React mounts, Helmet owns the tag
  // (language-aware zh/en) — drop the static copy or the page serves two. Remember it
  // first: a pre-rendered /skill/ page reuses it (lib/prerenderedMeta.ts), and keeps its
  // static body to fall back on if its data request fails.
  const staticDescription = document.querySelector('meta[name="description"]:not([data-rh])');
  const staticCanonical = document.querySelector('link[rel="canonical"]:not([data-rh])');
  rememberPrerenderedPage(
    staticDescription?.getAttribute("content") ?? null,
    staticCanonical?.getAttribute("href") ?? null,
    document.querySelector('meta[name="ash:install"]')?.getAttribute("content") ?? null,
    document.querySelector('meta[name="ash:tested"]')?.getAttribute("content") ?? null,
    document.getElementById("root")?.innerHTML ?? null,
    document.querySelector('meta[name="ash:best"]')?.getAttribute("content") ?? null,
    document.querySelector('meta[name="ash:related"]')?.getAttribute("content") ?? null,
  );
  staticDescription?.remove();
  if (staticCanonical?.getAttribute("href") === "https://agentskillshub.top/") {
    staticCanonical.remove();
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <HelmetProvider>
        <App />
      </HelmetProvider>
    </StrictMode>,
  );
}
