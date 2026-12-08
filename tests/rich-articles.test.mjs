import test from "node:test";
import assert from "node:assert/strict";
import { buildRichMessage, parseRichArticle } from "../src/services/rich-articles.ts";

test("rich article parser accepts the #article directive", () => {
  const article = parseRichArticle("#article\n<h1>Title</h1><p>Body</p>");
  assert.equal(article.html, "<h1>Title</h1><p>Body</p>");
  assert.equal(article.is_rtl, false);
});
test("rich article parser detects Persian RTL content", () => {
  assert.equal(parseRichArticle("#article\n<h1>سلام</h1>").is_rtl, true);
});
test("rich article parser maps Telegram media references", () => {
  const article = parseRichArticle("#article\n<img src=\"tg://photo?id=FILE_ID\"/>");
  assert.deepEqual(article.media[0], { id: "m_p_1", media: { type: "photo", media: "FILE_ID" } });
  assert.match(article.html, /tg:\/\/photo\?id=m_p_1/);
});
test("rich article parser reports oversized and empty articles", () => {
  assert.match(parseRichArticle("#article").error, /خالی/);
  assert.match(parseRichArticle("#article\n" + "x".repeat(32769)).error, /۳۲۷۶۸/);
});
test("buildRichMessage keeps media and appends the signature", () => {
  const result = buildRichMessage({
    rich_html: "<h1>Title</h1>",
    rich_media: [{ id: "m_p_1", media: { type: "photo", media: "FILE_ID" } }],
    is_rtl: true
  }, "<p>Signature</p>");
  assert.equal(result.is_rtl, true);
  assert.match(result.html, /Signature/);
  assert.equal(result.media.length, 1);
});
