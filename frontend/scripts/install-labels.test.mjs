import { test } from "node:test";
import assert from "node:assert/strict";
import { distinctLabels, withMethod } from "../src/lib/installLabels.mjs";

test("two README lines for the same tool get numbered labels, in order", () => {
  const out = distinctLabels([
    { label: "Claude Code", command: "/plugin marketplace add acme/clips" },
    { label: "Claude Code", command: "/plugin install clips@acme" },
    { label: "Cursor", command: "npx skills add acme/clips --agent cursor" },
    { label: "Git Clone", command: "git clone https://github.com/acme/clips.git" },
  ]);
  assert.deepEqual(out.map((o) => o.label), ["Claude Code 1/2", "Claude Code 2/2", "Cursor", "Git Clone"]);
  assert.equal(new Set(out.map((o) => o.label)).size, out.length, "no two tabs read the same");
});

test("labels used once, the commands and the other fields are left alone", () => {
  const options = [
    { label: "npx", command: "npx acme", fromReadme: true },
    { label: "Git Clone", command: "git clone https://github.com/acme/x.git" },
  ];
  assert.deepEqual(distinctLabels(options), options);
  assert.deepEqual(distinctLabels([]), []);
});

test("numbered tabs keep the method they share, so copies group by tool", () => {
  const out = withMethod([
    { label: "Claude Code", command: "/plugin marketplace add acme/clips" },
    { label: "Claude Code", command: "/plugin install clips@acme" },
    { label: "Cursor", command: "npx skills add acme/clips --agent cursor" },
  ]);
  assert.deepEqual(out.map((o) => [o.label, o.method]), [
    ["Claude Code 1/2", "Claude Code"],
    ["Claude Code 2/2", "Claude Code"],
    ["Cursor", "Cursor"],
  ]);
  assert.equal(out[1].command, "/plugin install clips@acme", "the command is untouched");
});

test("three of a kind count to three", () => {
  const out = distinctLabels([{ label: "pip" }, { label: "pip" }, { label: "pip" }]);
  assert.deepEqual(out.map((o) => o.label), ["pip 1/3", "pip 2/3", "pip 3/3"]);
});
