# AgentSkillsHub Edge Proxy (Cloudflare Worker)

GitHub Pages serves static files directly and does not support:
- Content negotiation (`Accept: text/markdown` -> `Content-Type: text/markdown; charset=utf-8`)
- Custom HTTP response headers such as RFC 8288 `Link` headers on `/`

This Worker sits in front of `agentskillshub.top/` (once DNS is on Cloudflare with Orange Cloud proxy enabled) and adds both capabilities while passing every other route straight through to GitHub Pages.

## Deploy (once DNS is moved from Spaceship to Cloudflare)

1. Move `agentskillshub.top` nameservers at Spaceship to Cloudflare (Free plan) and keep the four GitHub Pages A records (`185.199.108-111.153`) with Proxy status **Proxied** (orange cloud), SSL/TLS mode **Full (strict)**.
2. Uncomment the `routes` block in `wrangler.toml`.
3. Deploy:
   ```bash
   cd ops/edge-proxy
   npx wrangler deploy
   ```
4. Verify:
   ```bash
   curl -sI https://agentskillshub.top/ | grep -i '^link:'
   curl -sI -H 'Accept: text/markdown' https://agentskillshub.top/ | grep -i '^content-type:'
   ```

## Gone audit pages → skill pages (2026-11)

`auditGoneRedirect` in `worker.js`: when GitHub Pages answers 404 for `/audit/<owner>/<repo>/` (the build stopped writing that audit page, usually a SAFE repo under 500 stars) and `/skill/<owner>/<repo>/` exists, the Worker answers `301` to the skill page, which shows the same grade. Any other 404 is passed through unchanged, and `/best/*` is never touched. Bingbot's own fetches in the log (11-22 to 11-25) hit 86 such 404s out of 293 audit URLs.

`bot-ranges.js` also carries Bing's published Bingbot ranges (`https://www.bing.com/toolbox/bingbot.json`), so Bingbot rows record `verified` or `unverified_ip` instead of `no_cidr_list`.

## Analytics Engine Telemetry (2026-11-27, migrated off KV)

Crawler and AI referral telemetry was migrated from Workers KV (`AI_CRAWL_KV`, 1K free `put`/day limit — exceeded when `GPTBot` swept 1,151 `/audit/*` URLs on 2026-11-27) to **Cloudflare Workers Analytics Engine** (`AI_CRAWL_AE`, dataset `ash_ai_crawl_log`, 100K free writes/day, zero KV quota).

- `/audit/*` stays in `wrangler.toml` `routes` **solely** for `auditGoneRedirect`, and is excluded from telemetry by `isTelemetryPath()` in `worker.js`.
- Query with `CLOUDFLARE_API_TOKEN=<Account Analytics: Read token> python3 ops/geo/ai_crawl_audit.py` (falls back to legacy KV read when AE SQL is unavailable).

Nothing deploys this Worker automatically. After review: `cd ops/edge-proxy && node --test worker.test.mjs && npx wrangler deploy`, then check one gone URL, e.g. `curl -sI https://agentskillshub.top/audit/bitwarden/mcp-server/` should answer `301` with `location: https://agentskillshub.top/skill/bitwarden/mcp-server/`.

## Crawler log relay (2026-12-01)

`forwardCrawlerLog` in `worker.js` posts one record per crawler request (user agent matched by `DRAIN_CRAWLER`; visitors are never sent) to the same relay that carries jasonzhu.ai's logs into the local GEOInflow, so OpenSEO's "AI 抓取日志" tab has data for this site too. The record uses the Vercel Log Drain shape and is signed with HMAC-SHA1 (`x-vercel-signature`). The send runs in `waitUntil`; a relay that is down never changes a response.

- It only sees requests on this Worker's routes (`wrangler.toml`): `/`, `/best/*`, `/audit/*`, `/how-we-grade*`, `/ai-info*`, `/llms*`, `/sitemap*`, `/mcp`. `/skill/*`, `/blog/*` and the rest go straight to GitHub Pages and are not logged.
- Off unless both Worker secrets are set: `npx wrangler secret put GEO_DRAIN_URL` (the relay function's URL) and `npx wrangler secret put GEO_DRAIN_SECRET` (the relay's `EDGE_DRAIN_SECRET`). Neither value belongs in this repository.
- To stop it: `npx wrangler secret delete GEO_DRAIN_URL`.
