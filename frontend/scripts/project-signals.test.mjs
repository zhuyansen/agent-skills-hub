import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GAME_CHEAT_FLAG, POPULARITY_FLAG, excludedFromRails, gameCheatTerm, popularityAnomaly, projectFlags, railSafe,
} from "../src/lib/projectSignals.mjs";

// Rows from the homepage's Trending rail on 2026-12-05 (the landing payload's fields).
const EXECUTOR = {
  repo_full_name: "rickhayashi296/codex-executor-luau", repo_name: "codex-executor-luau",
  description: "Codex Executor — Luau script hub, auto-farm configuration, ESP visual module, and teleport profiles for Windows 10/11 (v1.0.2).",
  topics: '["codex", "codex-keyless", "roblox", "roblox-executor"]',
  stars: 617, forks: 0, created_at: "2026-11-30T04:33:21", pushed_at: "2026-11-30T04:33:43",
};
const LURE = {
  repo_full_name: "SaiFuller/windsurf-editor-session-manager-win64", repo_name: "windsurf-editor-session-manager-win64",
  description: "Windsurf Editor — Standalone Windows 10/11 (x64) local CUDA 12.8 / FP8 / GGUF inference runner",
  topics: '["claude-code", "windsurf"]', stars: 239, forks: 0,
  created_at: "2026-11-30T02:40:34", pushed_at: "2026-11-30T02:40:57",
};
const REAL = {
  repo_full_name: "mocasus/unprompted", repo_name: "unprompted",
  description: "Art-directed web design engine & anti-slop filter for AI coding agents",
  topics: '["agent-skills", "mcp-server"]', stars: 649, forks: 19,
  created_at: "2026-11-29T15:09:21", pushed_at: "2026-12-04T13:12:09",
};

test("the Codex Executor repo raises both checks", () => {
  assert.deepEqual(projectFlags(EXECUTOR), [GAME_CHEAT_FLAG, POPULARITY_FLAG]);
});

test("a Windows-installer lure with bought-looking stars is a popularity anomaly only", () => {
  assert.deepEqual(projectFlags(LURE), [POPULARITY_FLAG]);
});

test("a real new project stays on the rails", () => {
  assert.deepEqual(projectFlags(REAL), []);
  assert.deepEqual(railSafe([EXECUTOR, REAL, LURE]).map((s) => s.repo_name), ["unprompted"]);
});

test("cheat words need a game title, and security tools are left alone", () => {
  assert.equal(gameCheatTerm("codex-executor", "Run Codex CLI tasks with a task executor", ["codex"]), "");
  assert.equal(gameCheatTerm("esp32-mcp", "Flash ESP32 boards", ["esp-idf"]), "");
  assert.equal(gameCheatTerm("fivem-security-audit", "Reviews FiveM resources", ["fivem-exploit", "anticheat"]), "");
  assert.equal(gameCheatTerm("anti-cheat-engine", "Game anti-cheat that detects aimbots", []), "");
  assert.ok(gameCheatTerm("cheat-suite", "Undetected anti-cheat bypass for Fortnite", []));
  assert.ok(gameCheatTerm("blooket", "", ["blooket-exploit"]));
  assert.ok(gameCheatTerm("x", "Valorant toolkit", ["valorant-aimbot-2026"]));
});

test("the popularity check wants 100+ stars, 0 forks and no push after two days", () => {
  const created = "2026-11-30T00:00:00";
  assert.ok(popularityAnomaly(100, 0, created, "2026-12-02T00:00:00"));
  assert.ok(!popularityAnomaly(99, 0, created, created));
  assert.ok(!popularityAnomaly(617, 1, created, created));
  assert.ok(!popularityAnomaly(617, undefined, created, created));
  assert.ok(!popularityAnomaly(617, 0, created, "2026-12-02T00:01:00"));
  assert.ok(!popularityAnomaly(617, 0, null, created));
  assert.ok(!popularityAnomaly(118, 0, created, created, 58)); // an author with an audience
});

test("a repo GitHub no longer serves stays off the rails", () => {
  assert.ok(excludedFromRails({ ...REAL, repo_status: "gone" }));
  assert.ok(!excludedFromRails({ ...REAL, repo_status: "live" }));
});

test("rows without forks or dates (weekly snapshots) are judged by the game check alone", () => {
  assert.ok(excludedFromRails({ repo_name: "codex-luau-workspace", description: "Codex Executor — Codex Roblox Script Executor", stars: 233 }));
  assert.ok(!excludedFromRails({ repo_name: "unslop", description: "A Claude skill", stars: 26184 }));
  assert.deepEqual(railSafe(null), []);
});
