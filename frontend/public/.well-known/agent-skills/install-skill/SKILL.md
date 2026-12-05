---
name: install-skill
description: Retrieve pre-install security verification commands and safe install instructions for an indexed AI agent skill or MCP server on AgentSkillsHub.
---

# Install Agent Skill Safely (AgentSkillsHub)

Use this skill to retrieve CLI audit and install commands plus a pre-install safety checklist for an AI agent skill or MCP server indexed on [AgentSkillsHub](https://agentskillshub.top/).

## When to use

- The user has selected a specific skill or MCP server (`owner/repo`) and wants to install it.
- You need the exact CLI audit command, `git clone` command, canonical Hub URL, and safety notes to present to the user.

## Endpoints & tools

1. **Remote Streamable HTTP MCP Server** (`https://agentskillshub.top/mcp`, no auth required):
   - Tool: `get_skill_install`
   - Arguments: `{"repo": "owner/repo"}`
   - Returns: `repo`, `security_grade`, `cli_audit`, `git_clone`, `skill_url`, and `safety_note`.

2. **Local CLI**:
   ```bash
   npx @agentskillshub/cli install owner/repo --json
   ```

## Pre-install safety workflow

1. Check the repository's security grade via `audit_skill` (or `npx @agentskillshub/cli audit owner/repo`).
2. Refuse to recommend automatic installation if the grade is `unsafe` or `reject`; warn clearly if `caution` or `unaudited`.
3. Present the audit command, clone/install command, and canonical skill page (`https://agentskillshub.top/skill/<owner>/<repo>/`) so the user can review `SKILL.md` and package scripts before running anything.
4. This skill never executes installation commands on its own — return commands for explicit user or runtime approval.
