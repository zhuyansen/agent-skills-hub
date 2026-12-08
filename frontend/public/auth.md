# auth.md — AgentSkillsHub Agent Registration & Access Guide

- **Authentication Mode**: `anonymous` (public read-only endpoints require no authentication, no API key, and no OAuth token).
- **Agent Registration**: Not required (`available=false` for self-service token registration; anonymous access is granted directly on all public discovery, search, audit, Markdown, and MCP endpoints).
- **Canonical Host**: `https://agentskillshub.top`

## Agent Registration & Credential Policy

Autonomous AI agents do **not** need to register, create an account, or request an access token to use AgentSkillsHub's public endpoints:
- Identity type: `anonymous` (no registration endpoint required for public catalog queries).
- Do not submit human checkout or email verification forms programmatically.

## Public Anonymous Endpoints (Ready Now)

- **Remote MCP Server (Streamable HTTP)**: `POST https://agentskillshub.top/mcp` (`search_skills`, `audit_skill`, `get_skill_install`)
- **Search for Agents (Markdown)**: `GET https://agentskillshub.top/.well-known/search?q=<query>`
- **Markdown Content Negotiation**: `GET https://agentskillshub.top/` with `Accept: text/markdown`
- **API Catalog (RFC 9727)**: `GET https://agentskillshub.top/.well-known/api-catalog`
- **OpenAPI 3.1 Spec**: `GET https://agentskillshub.top/openapi.json`
- **Agent Skills Index (v0.2.0)**: `GET https://agentskillshub.top/.well-known/agent-skills/index.json`
- **MCP Server Card**: `GET https://agentskillshub.top/.well-known/mcp/server-card.json`
- **A2A Agent Card**: `GET https://agentskillshub.top/.well-known/agent-card.json`
