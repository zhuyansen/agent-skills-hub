/**
 * The withdrawn list: the 8,107 URLs taken out of the index on 2026-12-23 (cut /skill/ pages and
 * the /browse/ and /category/ pages, now noindex; /audit/ pages, now redirects to their /skill/
 * page). public/sitemap-withdrawn.xml lists them with that day as lastmod, so Google recrawls
 * them and sees the change. On 2026-12-25 the 157 /daily/<date>/ pages published until then
 * joined the list, dated that day: they went noindex with that day's deploy and left
 * sitemap-daily.xml (generate-daily-pages.mjs). Later day pages are noindex from the start and
 * are never listed. On 2026-12-29 the second /skill/ round added the 858 pages it took out
 * (ops/gsc/skill_search.py MIN_IMPRESSIONS), dated that day. Since 2026-12-30, 44 of the first
 * round's URLs (42 /audit/, 2 /skill/) answer 404 instead: their repos look star-farmed
 * (star-farm.mjs) and get no page at all.
 *
 * Since 2026-12-25 the build also writes them at the end of sitemap-top.xml, after
 * WITHDRAWN_MARKER. On its own the file was submitted to Search Console on 12-24 and named in
 * robots.txt, and a day later Google had not fetched it. No sitemap submitted on its own since
 * 2026-10-17 has left "pending" there, while sitemap-top.xml is fetched every day.
 *
 * Readers that want the pages we do want indexed stop at the marker: the live-page check and
 * the IndexNow diff (through urlEntries in indexnow-changes.mjs), ops/index/index_watch.py and
 * ops/geo/entity_edges.py (each holds a copy of the marker).
 *
 * Temporary. Once most of the URLs have been recrawled (check late January 2027), remove the
 * file, this module, its call in generate-sitemap.mjs and the robots.txt line.
 */

export const WITHDRAWN_FILE = "sitemap-withdrawn.xml";
/** In a urlset, every <url> after this comment is a withdrawn URL. */
export const WITHDRAWN_MARKER = "<!-- withdrawn-urls:";

const URL_BLOCK = /<url>[\s\S]*?<\/url>/g;
const LOC = /<loc>([^<]+)<\/loc>/;

/** A urlset up to its withdrawn tail: the pages we want read. The whole text when it has no tail. */
export function liveUrlset(xml) {
  const at = xml.indexOf(WITHDRAWN_MARKER);
  return at < 0 ? xml : xml.slice(0, at);
}

/**
 * The <url> blocks of the withdrawn list, as written, minus any URL in `live`: a page that is
 * back in a sitemap as a page to index is not withdrawn any more.
 */
export function withdrawnBlocks(listXml, live) {
  return (listXml.match(URL_BLOCK) ?? []).filter((block) => {
    const loc = block.match(LOC)?.[1].trim();
    return loc && !live.has(loc);
  });
}

/** `urlsetXml` with the withdrawn blocks added before its closing tag; unchanged when there are none. */
export function withWithdrawnTail(urlsetXml, blocks) {
  const end = urlsetXml.lastIndexOf("</urlset>");
  if (blocks.length === 0 || end < 0) return urlsetXml;
  const note = `${WITHDRAWN_MARKER} ${blocks.length} URLs taken out of the index since 2026-12-23, listed here for a while so they are recrawled -->`;
  return `${urlsetXml.slice(0, end)}  ${note}\n${blocks.map((block) => `  ${block}`).join("\n")}\n</urlset>`;
}
