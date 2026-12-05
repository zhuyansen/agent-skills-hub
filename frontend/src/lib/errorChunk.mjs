/**
 * The bundle file and position an error was thrown from: the first
 * "/assets/<file>.js:<line>:<column>" in its stack, however the browser writes its frames
 * ("at f (url)" in Chrome, "f@url" in Safari and Firefox). Each lazy page is its own file,
 * named after the page (SkillDetailPage-<hash>.js), so this says whose code failed.
 *
 * Component names cannot: the production build shortens them to two letters that change
 * with every build (the first version of the error report sent those).
 *
 * Test: node --test scripts/error-chunk.test.mjs
 */
const ASSET_FRAME = /\/assets\/([\w.-]+\.js:\d+:\d+)/;

export function failingChunk(stack) {
  const match = ASSET_FRAME.exec(typeof stack === "string" ? stack : "");
  return match ? match[1] : "";
}
