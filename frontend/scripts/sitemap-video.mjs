/**
 * sitemap-video.xml: one <url> per page that embeds one of our YouTube videos, each with a <video:video> block
 * (Google's video sitemap extension). The pages and videos are listed in site-videos.json; each page's own
 * VideoObject markup must say the same title, description, upload date and length.
 *
 * Why: The Art of SEO (4th ed., ch. 12, "Google Videos and Universal Search") recommends a video sitemap next to
 * on-page VideoObject markup, so Google ties the video to the page that embeds it (2026-12-11).
 */

const xml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Date, time and UTC offset, as YouTube's watch page states uploadDate (same rule as scenario-video.mjs). */
const FULL_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Throws on an entry Google would reject, so a bad entry fails the build instead of shipping. */
export function checkVideo(v) {
  const where = `site-videos.json ${v.page || "(no page)"}`;
  if (!/^\/.*\/$/.test(v.page || "")) throw new Error(`${where}: page must be a path with a trailing slash`);
  if (!/^[\w-]{11}$/.test(v.id || "")) throw new Error(`${where}: id must be an 11-character YouTube id`);
  for (const k of ["title", "description"]) if (!v[k]) throw new Error(`${where}: ${k} is empty`);
  if (!FULL_TIMESTAMP.test(v.uploadDate || "")) throw new Error(`${where}: uploadDate needs date, time and UTC offset`);
  if (!DAY.test(v.added || "")) throw new Error(`${where}: added must be YYYY-MM-DD`);
  if (!Number.isInteger(v.durationSeconds) || v.durationSeconds <= 0) throw new Error(`${where}: durationSeconds must be a positive integer`);
}

export function buildVideoSitemap(site, videos) {
  const urls = videos.map((v) => {
    checkVideo(v);
    return `  <url>
    <loc>${xml(site + v.page)}</loc>
    <lastmod>${v.added}</lastmod>
    <video:video>
      <video:thumbnail_loc>${xml(`https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg`)}</video:thumbnail_loc>
      <video:title>${xml(v.title)}</video:title>
      <video:description>${xml(v.description)}</video:description>
      <video:player_loc>${xml(`https://www.youtube.com/embed/${v.id}`)}</video:player_loc>
      <video:duration>${v.durationSeconds}</video:duration>
      <video:publication_date>${xml(v.uploadDate)}</video:publication_date>
    </video:video>
  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${urls.join("\n")}
</urlset>`;
}
