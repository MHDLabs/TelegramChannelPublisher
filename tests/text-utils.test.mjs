import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, parseSqliteUtc, processUserText, splitHtml } from "../src/utils/text.ts";

test("escapeHtml escapes markup-sensitive characters", () => {
  assert.equal(escapeHtml("<b> & \\""), "&lt;b&gt; &amp; &quot;");
});
test("processUserText safely escapes plain text", () => {
  assert.equal(processUserText("Hello <world>", [], "manual"), "Hello &lt;world&gt;");
});
test("processUserText linkifies ordinary URLs", () => {
  assert.match(processUserText("Visit https://example.com", [], "manual"), /<a href="https:\/\/example.com">/);
});
test("parseSqliteUtc parses SQLite UTC timestamps", () => {
  assert.equal(parseSqliteUtc("2026-12-08 12:00:00"), Date.UTC(2026, 11, 8, 12, 0, 0));
});
test("splitHtml splits long text into bounded chunks", () => {
  const chunks = splitHtml("alpha beta gamma delta epsilon", 10);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 10));
});
