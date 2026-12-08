import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, parseSqliteUtc, processFormattedText, processUserText, splitHtml } from "../src/utils/text.ts";
import { composeCaption } from "../src/services/content.ts";

test("escapeHtml escapes markup-sensitive characters", () => {
  assert.equal(escapeHtml("<b> &"), "&lt;b&gt; &amp;");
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

test("processFormattedText preserves nested bold and linked signature entities", () => {
  const html = processFormattedText("OpenAI", [
    { type: "bold", offset: 0, length: 6 },
    { type: "text_link", offset: 0, length: 6, url: "https://example.com" }
  ]);
  assert.equal(html, '<b><a href="https://example.com">OpenAI</a></b>');
});
test("processFormattedText preserves plain text and linkifies URLs", () => {
  assert.equal(
    processFormattedText("Visit https://example.com"),
    'Visit <a href="https://example.com">https://example.com</a>'
  );
});
test("composeCaption appends formatted signature only below real post content", () => {
  assert.equal(composeCaption("", "", "<b>Signature</b>", true), "");
  assert.equal(composeCaption("<i>Post</i>", "", "__MHD_SIGNATURE_HTML_V1__\n<b>Signature</b>", true), "<i>Post</i>\n\n<b>Signature</b>");
});

test("composeCaption safely handles signatures saved by older versions", () => {
  assert.equal(
    composeCaption("Post", "", "My <signature> https://example.com", true),
    'Post\n\nMy &lt;signature&gt; <a href="https://example.com">https://example.com</a>'
  );
});


test("composeCaption adds a signature below an existing Rich post without a separate caption", () => {
  assert.equal(
    composeCaption("", "", "__MHD_SIGNATURE_HTML_V1__\n<b>Signature</b>", true, true),
    "<b>Signature</b>"
  );
});
