---
name: audit-skill
description: Check the rule-based security grade (safe, caution, unsafe, reject, unaudited) and quality score of any GitHub AI agent skill or MCP server before installing it.
---

# Audit Skill Security (AgentSkillsHub)

Use this skill to vet a GitHub AI agent skill, Claude Skill, or MCP server against AgentSkillsHub's 44 published security rules before installation.

## When to use

- The user asks "is `<owner>/<repo>` safe to install?" or shares a GitHub repository URL for an agent skill or MCP server.
- Before recommending or executing any install command for a third-party skill or MCP server.

## Endpoints & tools

1. **Remote Streamable HTTP MCP Server** (`https://agentskillshub.top/mcp`, no auth required):
   - Tool: `audit_skill`
   - Arguments: `{"repo": "owner/repo"}` (accepts `owner/repo` or full `https://github.com/owner/repo` URL)
   - Returns: `found`, `security_grade`, `quality_score`, `stars`, `audit_url`, `skill_url` (or `analyzer_url` if not yet indexed).

2. **Local CLI**:
   ```bash
   npx @agentskillshub/cli audit owner/repo --json
   ```

3. **Live Browser Analyzer (for any unindexed or low-star public GitHub repo)**:
   - Direct URL: `https://agentskillshub.top/analyzer/?repo=owner/repo`
   - Grading methodology and all 44 rules: `https://agentskillshub.top/how-we-grade/`

## Interpreting security grades

- **safe**: No high- or reject-level patterns matched under our 44 README rules.
- **caution**: Medium-risk operational patterns (e.g. elevated privileges, multiple API keys, persistence) — review before running.
- **unsafe**: High-risk patterns (e.g. untrusted download-and-execute, credential exfiltration, covert agent instructions).
- **reject**: Severe malicious or high-confidence abuse patterns — do not install.
- **unaudited**: README was unavailable or not yet graded. Never represent `unaudited` as safe.
