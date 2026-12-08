import test from "node:test";
import assert from "node:assert/strict";
import { parseTelegramRichMessage, buildTelegramRichMessage } from "../src/services/telegram-rich.ts";
import { buildRichMessage } from "../src/services/rich-articles.ts";

const photo = (id, width = 800, height = 800) => ({
  type: "photo",
  photo: [
    { file_id: id + "_small", width: 90, height: 90 },
    { file_id: id + "_large", width, height }
  ]
});

test("parses forwarded slideshow blocks and selects largest reusable photo file IDs", () => {
  const parsed = parseTelegramRichMessage({
    is_rtl: true,
    blocks: [
      { type: "paragraph", text: "جوری که من کاربرای لینوکسو می‌بینم" },
      { type: "slideshow", blocks: [photo("p1"), photo("p2"), photo("p3")] }
    ]
  });

  assert.equal(parsed.error, undefined);
  assert.equal(parsed.is_rtl, true);
  assert.equal(parsed.media_count, 3);
  assert.equal(parsed.blocks[1].type, "slideshow");
  assert.deepEqual(parsed.blocks[1].blocks.map(block => block.photo), [
    { type: "photo", media: "p1_large" },
    { type: "photo", media: "p2_large" },
    { type: "photo", media: "p3_large" }
  ]);
  assert.match(parsed.text, /کاربرای لینوکس/);
});

test("preserves nested quotations, rich text links and rich buttons", () => {
  const parsed = parseTelegramRichMessage({
    blocks: [
      { type: "blockquote", blocks: [{ type: "paragraph", text: ["متن ", { type: "bold", text: "مهم" }] }] },
      { type: "paragraph", text: ["بازدید از ", { type: "url", text: "وب‌سایت", url: "https://example.com" }] },
      { type: "buttons", buttons: [{ text: "GitHub", style: "primary", url: "https://github.com/" }] }
    ]
  });

  assert.equal(parsed.error, undefined);
  assert.equal(parsed.blocks[0].blocks[0].text[1].type, "bold");
  assert.equal(parsed.blocks[1].text[1].url, "https://example.com");
  assert.equal(parsed.blocks[2].buttons[0].url, "https://github.com/");
  assert.match(parsed.text, /GitHub/);
});

test("converts received media blocks into InputMedia objects", () => {
  const parsed = parseTelegramRichMessage({
    blocks: [
      { type: "video", video: { file_id: "video-id", duration: 12, width: 640, height: 360 }, has_spoiler: true },
      { type: "document", document: { file_id: "document-id" } },
      { type: "voice_note", voice_note: { file_id: "voice-id", duration: 4 } }
    ]
  });

  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.blocks[0].video, {
    type: "video", media: "video-id", has_spoiler: true, duration: 12, width: 640, height: 360
  });
  assert.deepEqual(parsed.blocks[1].document, { type: "document", media: "document-id" });
  assert.deepEqual(parsed.blocks[2].voice_note, { type: "voice_note", media: "voice-id", duration: 4 });
});

test("converts formatted signatures to RichText blocks without flattening links", () => {
  const result = buildTelegramRichMessage({
    rich_blocks: [{ type: "paragraph", text: "Original" }],
    is_rtl: true
  }, '<b>امضا</b> <a href="https://example.com">وب‌سایت</a>');

  assert.equal(result.is_rtl, true);
  assert.equal(result.blocks.length, 2);
  assert.deepEqual(result.blocks[1].text, [
    { type: "bold", text: "امضا" },
    " ",
    { type: "url", text: "وب‌سایت", url: "https://example.com" }
  ]);
});

test("keeps the existing #article HTML path intact", () => {
  const result = buildRichMessage({
    rich_html: "<h1>Title</h1>",
    rich_media: [{ id: "m_p_1", media: { type: "photo", media: "FILE_ID" } }],
    is_rtl: true
  }, "<p>Signature</p>");

  assert.equal(result.html, "<h1>Title</h1>\n\n<p>Signature</p>");
  assert.equal(result.media[0].media.media, "FILE_ID");
});

test("rejects malformed, oversized and over-nested rich payloads", () => {
  assert.ok(parseTelegramRichMessage({ blocks: [] }).error);
  assert.ok(parseTelegramRichMessage({
    blocks: Array.from({ length: 501 }, () => ({ type: "paragraph", text: "x" }))
  }).error);

  let nested = { type: "paragraph", text: "too deep" };
  for (let i = 0; i < 17; i += 1) nested = { type: "blockquote", blocks: [nested] };
  assert.ok(parseTelegramRichMessage({ blocks: [nested] }).error);
});

test("converts Video.cover PhotoSize to the InputMediaVideo file_id string", () => {
  const parsed = parseTelegramRichMessage({
    blocks: [{
      type: "video",
      video: {
        file_id: "video-id",
        width: 1280,
        height: 720,
        duration: 30,
        cover: { file_id: "cover-id", width: 640, height: 360 }
      }
    }]
  });

  assert.equal(parsed.error, undefined);
  assert.equal(parsed.blocks[0].video.cover, "cover-id");
});
