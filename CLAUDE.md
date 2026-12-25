# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture Decisions (Non-negotiable)

These are locked-in decisions from past session postmortems. Do NOT deviate without explicit user approval.

1. **Data persistence**: Always use Supabase (production) or local Postgres (dev) for any multi-user data. **NEVER use localStorage as the primary data layer** for features that involve more than one user or cross-device sync. localStorage is only acceptable for per-device UI preferences (theme, language, collapsed sidebars).
2. **Language**: TypeScript strict mode. No `any` types — use `unknown` + type guards or proper generics.
3. **Frontend framework**: React 19 + React Router 7 + Vite. Do not introduce Next.js or other meta-frameworks here — the Hub is a pure SPA with build-time SEO page generation.
4. **Styling**: Tailwind CSS 4 with `@custom-variant dark (&:where(.dark, .dark *))` for dark mode. No CSS-in-JS libraries.
5. **Deployment**: GitHub Pages via GitHub Actions (`.github/workflows/deploy.yml`). Never introduce a new hosting platform without reviewing the domain + SSL + CDN setup first.

## UI & Visual Work

- After every visual change, take a screenshot (via preview_screenshot) and verify against user intent before moving on.
- Do NOT change colors, spacing, typography, or theme values unless the user explicitly asks. "Fix this bug" never means "redesign the palette".
- Use hex codes, not adjectives. If the user says "a bit darker", ask for a specific hex before guessing.
- When in doubt, preview_inspect the element for computed styles rather than eyeballing a screenshot.

## Tool Installation & CLI Usage

Before installing or using any CLI tool, first verify in a sub-agent or quick search:
1. Does the tool exist on npm/pip/crates.io and is it actively maintained (commit in last 90 days)?
2. What exactly can it do — and can it NOT do (e.g., search-only vs. booking; read-only vs. write)?
3. What are the authentication requirements (API key, OAuth, cookie, manual QR login)?
4. Are there any known platform constraints (macOS SIP, Windows-only, requires sudo)?

State these findings upfront before the user invests time. Do not assume capability.

## Task Agents Pattern

For open-ended research, tool verification, or parallel exploration, spawn a sub-agent via the Agent tool instead of doing it inline:

- Tool capability verification: "Verify tool X exists, list its actual capabilities, flag any gaps."
- Multi-source research: "Compare 3 alternatives and return a decision matrix."
- Codebase discovery: "Find how feature X is implemented across the repo."

This keeps the main conversation clean and catches capability gaps before you commit to an approach. See `~/.claude/skills/newsite/SKILL.md` for the standardized web-project workflow.

---


## Build & Dev Commands

```bash
# Frontend (React 19 + Vite, port 5173)
cd frontend && npm install && npm run dev

# Build (includes TypeScript check + sitemap + skill page generation)
cd frontend && npm run build

# 快速校验(仅 tsc + vite,~2 分钟,不清 dist)—— 改 meta/文案/组件后推 main 前用它满足"build 必须过"红线。
# CI deploy 永远跑全量 build,静态页不会丢;本地全量只在改了 generate-* 脚本或数据管道时才需要。
cd frontend && npm run build:check

# Lint
cd frontend && npm run lint

# Backend (FastAPI, port 8000)
cd backend && source venv/bin/activate
uvicorn app.main:app --reload

# Manual data sync
cd backend && python sync_runner.py

# Backend tests (pytest, from backend/ with venv active) — not run in CI, run them yourself
cd backend && source venv/bin/activate
python -m pytest tests/                                  # all
python -m pytest tests/test_scorer.py -k <test_name>     # single file / single testruff check .                                             # lint (config: backend/ruff.toml)
# Tests for ops/radar/* also live in backend/tests (test_radar*.py); they add ops/radar to sys.path.

# Frontend script tests (node:test, one npm script per area — see package.json "test:*")
cd frontend && npm run test:redirects
cd frontend && node --test scripts/home-counts.test.mjs  # any single test file
cd frontend && npm run test:scenarios                    # scenario-search regression check

# Newsletter (only sends on Mondays; use --force for testing)
cd backend && python newsletter_runner.py --force
```

## Architecture

**Data flow**: GitHub API → `sync_runner.py` (6-phase collection) → Supabase PostgreSQL → Frontend SPA

**Dual-mode API client** (`frontend/src/api/client.ts`): Production uses Supabase PostgREST directly (no backend). When `VITE_API_BASE_URL` is set, falls back to FastAPI backend. The `supabaseClient.ts` has the actual query logic.

**Key RPC**: `get_landing_data()` in Supabase replaces 7+ API calls with a single round-trip for the homepage.

### Frontend (`frontend/`)
- React 19 + React Router 7 + Tailwind CSS 4 + Vite
- Pages live in `src/pages/` (Home, SkillDetail, SubSkill, Category, Compare, Author, Book, Pro, Submit, Directories, admin/…)
- Data access: `src/api/supabaseClient.ts` (reads), `supabaseSearch.ts` (search), `supabaseWrite.ts` (the few anon-allowed writes)
- Dark mode: class-based via `@custom-variant dark (&:where(.dark, .dark *))` in `index.css`
- i18n: Chinese/English via `src/i18n/`
- All category/skill URLs must use trailing slashes (GitHub Pages redirects without them → 301)

**Two rendering layers.** The SPA is only half the site. After `vite build`, `npm run build` runs ~19 `scripts/generate-*.mjs` scripts that query Supabase and write static HTML into `dist/` (skill pages, sub-skill pages, author/audit/scenario/comparison/book/daily pages, zh home, badges, RSS, search index, sitemaps, `llms.txt`). Static pages use `bp-`-prefixed CSS classes. If a change affects what crawlers see on a skill/category page, it usually belongs in a generator script, not (only) in a React component. `generate-sitemap.mjs` must run after every page generator; keep that order in `package.json`. The generators share one read of the catalog and one of the READMEs per build: the first one that needs them reads the database and saves the rows under `frontend/.build-cache/`, the later ones read that file (`scripts/build-cache.mjs`, opened and closed by the first and last steps of `npm run build`). A new generator that needs catalog rows calls `fetchAllSkills()` or `catalogRows()` from `shared-utils.mjs`; it does not page the `skills` table itself.

### Backend (`backend/`)
- FastAPI with SQLAlchemy 2.0, entry point: `app/main.py`
- Scheduler: `app/scheduler/jobs.py` → `sync_all_skills()` runs 6 phases (search, masters, extra repos, enrich, README fetch, upsert)
- Scoring: `app/services/scorer.py` (10 weighted signals → 0-100 composite score)
- Quality: `app/services/quality_analyzer.py` (6 dimensions: completeness, clarity, specificity, examples, readme_structure, agent_readiness)
- Email: `app/services/email_service.py` (Resend API, 1.2s delay between sends, 429 retry with backoff)

### Database (Supabase)
Core tables:
- `skills`: 25000+ repos with stars, score, category, quality metrics, readme_content
- `weekly_trending_snapshots`: weekly Top 20 by star_velocity (used for newsletter + Trending page)
- `skill_masters`: verified creators with GitHub + X profiles
- `subscribers`: newsletter (email verification via token)
- `extra_repos`: repos fetched by name on every sync, regardless of push date. Holds curated and community submissions (pending/approved/rejected; only `is_active` rows sync) and paced backfills tagged in `submitted_by`

Important: No `star_velocity` column on `skills` — compute as `(stars - prev_stars)`. The `first_seen` field = when skill was first indexed.

### CI/CD (`.github/workflows/`)
- `sync.yml`: Every 8 hours, tops up the `extra_repos` backfill queue (`backfill_extra_repos.py`), then runs `sync_runner.py` against Supabase
- `deploy.yml`: On push to main (or after sync), builds frontend and deploys to GitHub Pages
- `newsletter.yml`: Mondays 9:00 UTC, sends weekly trending email to verified subscribers
- ~20 other scheduled jobs (daily report, radar, README backfill, renamed repos, stale refresh, sub-skills, page checks, SEO scoreboard, analytics…). Each workflow's header comment explains its schedule and side effects — read it before changing the script it runs.

### Ops (`ops/`)
Operational scripts that are not part of the site build: the new-term radar (`ops/radar/radar.py`, run by `radar-daily.yml` / `radar-source.yml`, mails via Resend and writes only `radar_leads`), analytics/GSC digests. Hand-written working docs (playbooks, plans, outreach, research notes, weekly reports) are not kept in this repo: they stay on the maintainer's machine, `.gitignore` blocks their paths, and nobody should `git add -f` them. Many `ops/*-runs/` dirs are run artifacts, not code.

### Migrations
`supabase/migrations/NNN_description.sql`, numbered sequentially; take the next number. See Review Triggers / Hard Stops below.

### Vocabulary
`CONTEXT.md` pins the project's terms (Skill vs Repo, Score vs Quality Score, Star Velocity, Master, Verified Creator…). Use those words in code, copy and commits.

## Environment

Backend needs: `GITHUB_TOKEN`, `SUPABASE_DB_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `SITE_URL`, `ADMIN_TOKEN`

Frontend needs: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (in `frontend/.env`)

GitHub Secrets mirror these for CI workflows.

## Conventions

- Supabase anon key is read-only (RLS). Writes require the service role key.
- Newsletter only sends to `verified=true AND is_active=true` subscribers.
- Every sync is incremental: search is filtered to repos pushed since the last completed sync (minus 1h). The one exception is a query bounded by `created:>=`, which skips that filter (`sync_selection.with_push_filter`) so a dated wave of new repos is fetched in full. Every sync runs the full query set: the `search_queries` table mirrors all hardcoded queries and is appended each run, so the Sunday switch to EXTENDED_QUERIES changes nothing. A full crawl happens only when no completed sync exists. So a dormant repo that no query matched never enters the catalog on its own: backfill it through `extra_repos` (see `backend/app/services/extra_repo_backfill.py`).
- Frontend build output goes to `frontend/dist/`, deployed via GitHub Pages with custom domain `agentskillshub.top`.
- Vite dev server proxies `/api` to `localhost:8000` (configured in `vite.config.ts`).

## Code Quality Red Lines

These are hard limits. Any PR or commit violating them must be fixed before merge.

### File & Function Size
- **Max file length**: 800 lines. If a file exceeds this, split into modules.
- **Max function length**: 20 lines (excluding blank lines and comments). Extract helpers.
- **Max indentation depth**: 3 levels. Use early returns, guard clauses, or extract functions.

### Code Smells Checklist
Before committing, verify zero occurrences of:
- [ ] `any` type in TypeScript (use proper types or generics)
- [ ] Magic numbers (extract to named constants)
- [ ] Hardcoded API keys or secrets (use env variables)
- [ ] `console.log` left in production code (use proper logging or remove)
- [ ] Duplicated logic blocks >5 lines (extract to shared utility)
- [ ] Deeply nested callbacks >2 levels (use async/await or extract)
- [ ] Unused imports or variables (run `npm run lint` to catch)
- [ ] Missing error handling on async operations (always try/catch or .catch())

### Naming Conventions
- Components: `PascalCase` (e.g., `SkillCard.tsx`)
- Utilities/hooks: `camelCase` (e.g., `useStats.ts`, `inferSubcategory.ts`)
- Constants: `UPPER_SNAKE_CASE` (e.g., `OFFICIAL_ORGS`)
- CSS classes: `kebab-case` with `bp-` prefix for static pages
- Brand name in outward copy (X, GitHub, video, community, Club, newsletter): **AgentSkillsHub** or **agentskillshub.top**,
  never the spaced "Agent Skills Hub" (2026-12-14). The site's naming split from 806a51d1 stays: WebSite/title
  "AgentSkillsHub", Organization "Agent Skills Hub". See `.agents/product-marketing-context.md` for the exceptions.

### Review Triggers
When modifying these critical files, require extra scrutiny:
- `supabaseClient.ts`, `supabaseSearch.ts` — RLS bypass risk, query correctness
- `email_service.py` — rate limiting, subscriber privacy
- `sync_runner.py` — GitHub API quota, data integrity
- Any file in `supabase/migrations/` — irreversible schema changes

## Hard Stops (Waza-inspired)

Absolute rules. If any are violated, stop and fix before proceeding.

### Forbidden Actions
- **Never run destructive DB operations** without explicit user confirmation: `DELETE`, `DROP`, `TRUNCATE`, `UPDATE ... SET ... WHERE 1=1`
- **Never hardcode secrets** in source files. The `secret-scan.sh` hook will block, but don't even attempt it.
- **Never push to main without build passing**: `cd frontend && npm run build` must succeed.
- **Never send emails to all subscribers** without `--force` flag confirmation. Default: test with single email first.
- **Never modify RLS policies** via migration without documenting the security impact.

### Forbidden Phrases in Code
These phrases in comments or commit messages trigger mandatory review:
- "should work now" → must include test evidence
- "trivial change" → must explain why it's trivial
- "temporary fix" / "TODO: fix later" → must create a tracking issue or fix properly
- "works on my machine" → must verify in CI

### Escalation Rules
- Same bug after 2 fix attempts → stop, re-read the error, check assumptions
- API returning unexpected data → check Supabase RPC definition before changing frontend
- Build failing on CI but passing locally → check Node/env version mismatch first
- 3+ files changed in a "quick fix" → probably not quick, reconsider scope
