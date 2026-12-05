// node --test scripts/error-chunk.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { failingChunk } from "../src/lib/errorChunk.mjs";

test("Chrome's frames name the file the error came from", () => {
  const stack = [
    "TypeError: Cannot read properties of undefined (reading 'map')",
    "    at Qe (https://agentskillshub.top/assets/SkillDetailPage-IV1Knx7p.js:1:6789)",
    "    at Ua (https://agentskillshub.top/assets/react-vendor-CKVFXsVY.js:8:48211)",
  ].join("\n");
  assert.equal(failingChunk(stack), "SkillDetailPage-IV1Knx7p.js:1:6789");
});

test("Safari's and Firefox's frames do too", () => {
  const stack = [
    "Qe@https://agentskillshub.top/assets/CategoryPage-DByPj4tM.js:1:1203",
    "Ua@https://agentskillshub.top/assets/react-vendor-CKVFXsVY.js:8:48211",
  ].join("\n");
  assert.equal(failingChunk(stack), "CategoryPage-DByPj4tM.js:1:1203");
});

test("an error from outside the bundle, or with no stack, gives nothing", () => {
  assert.equal(failingChunk("SecurityError: Access is denied for this document."), "");
  assert.equal(failingChunk("    at chrome-extension://abc/content.js:1:22"), "");
  assert.equal(failingChunk(undefined), "");
  assert.equal(failingChunk(null), "");
});
