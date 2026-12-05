/**
 * A pre-rendered page's static content, kept on screen under the app's own header until the
 * page's data arrives (lib/ssrShell.mjs). The class hides the header placeholder the static
 * page carries; the rules are in index.css.
 */
export function StaticShell({ html }: { html: string }) {
  return <div className="ssr-in-app" dangerouslySetInnerHTML={{ __html: html }} />;
}
