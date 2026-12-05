---
name: search-skills
description: Search AgentSkillsHub's security-graded directory of open-source AI agent skills, Claude Skills, Codex skills, and MCP servers with category, star, quality, and security-grade filters.
---

# Search Agent Skills (AgentSkillsHub)

Use this skill to discover open-source AI agent skills, Claude Skills, Codex skills, and MCP servers indexed at [AgentSkillsHub](https://agentskillshub.top/).

## When to use

- The user wants to find a skill, plugin, or MCP server for a specific workflow (e.g. Postgres MCP, browser automation, code review, PPT/video generation).
- The user wants security-graded alternatives filtered to `safe` or `caution` before installing.

## Endpoints & tools

1. **Search for Agents (Markdown HTTP endpoint — no setup required)**:
   ```bash
   curl --get "https://agentskillshub.top/.well-known/search" --data-urlencode "q=postgres mcp"
   ```
   Optional query parameters: `category` (`mcp-server`, `claude-skill`, `codex-skill`, `agent-tool`, `ai-skill`, `llm-plugin`), `min_security` (`safe`, `caution`, `unaudited`, `unsafe`), `limit` (1–25).
   Supports `GET`, `HEAD`, and `QUERY` (RFC 10008). Returns `Content-Type: text/markdown; charset=utf-8`.

2. **Remote Streamable HTTP MCP Server** (`https://agentskillshub.top/mcp`, no auth required):
   - Tool: `search_skills`
   - Arguments: `{"query": "postgres", "category": "mcp-server", "min_security": "safe", "limit": 10}`
   - Connect via: `claude mcp add --transport http agentskillshub https://agentskillshub.top/mcp`

3. **Local CLI / Offline Index** (caches `/search-index.json` locally):
   ```bash
   npx @agentskillshub/cli search "postgres" --category mcp-server --safe --limit 5 --json
   ```

## Guidance for agents

- Surface each result's **security grade** (`safe`, `caution`, `unsafe`, `reject`, `unaudited`), **quality score** (0–100), and canonical URL (`https://agentskillshub.top/skill/<owner>/<repo>/`).
- Treat `unaudited` honestly as not yet graded rather than safe.
- Always run `audit-skill` before recommending that the user install a third-party repository.
