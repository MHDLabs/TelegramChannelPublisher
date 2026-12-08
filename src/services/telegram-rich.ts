const MAX_RICH_BLOCKS = 500;
const MAX_RICH_MEDIA = 50;
const MAX_RICH_DEPTH = 16;
const MAX_RICH_TEXT_LENGTH = 32768;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function richTextToPlain(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(richTextToPlain).join("");
  if (!isObject(value)) return "";
  if (value.type === "custom_emoji") return value.alternative_text || "";
  if (value.type === "mathematical_expression") return value.expression || "";
  if (value.type === "button") return richTextToPlain(value.button && value.button.text);
  if (Object.prototype.hasOwnProperty.call(value, "text")) return richTextToPlain(value.text);
  return value.alternative_text || "";
}

function captionToPlain(caption) {
  if (!caption) return "";
  if (typeof caption === "string" || Array.isArray(caption)) return richTextToPlain(caption);
  return [richTextToPlain(caption.text), richTextToPlain(caption.credit)].filter(Boolean).join(" ");
}

function blockToPlain(block) {
  if (!isObject(block)) return "";
  const parts = [];
  if (block.text != null) parts.push(richTextToPlain(block.text));
  if (block.expression) parts.push(block.expression);
  if (block.summary != null) parts.push(richTextToPlain(block.summary));
  if (block.credit != null) parts.push(richTextToPlain(block.credit));
  if (block.caption) parts.push(captionToPlain(block.caption));
  if (Array.isArray(block.blocks)) parts.push(block.blocks.map(blockToPlain).filter(Boolean).join("\n"));
  if (Array.isArray(block.items)) {
    for (const item of block.items) {
      if (Array.isArray(item.blocks)) parts.push(item.blocks.map(blockToPlain).filter(Boolean).join("\n"));
    }
  }
  if (Array.isArray(block.cells)) {
    for (const row of block.cells) {
      if (Array.isArray(row)) {
        for (const cell of row) if (cell && cell.text != null) parts.push(richTextToPlain(cell.text));
      }
    }
  }
  if (Array.isArray(block.buttons)) {
    for (const button of block.buttons) parts.push(richTextToPlain(button && button.text));
  }
  return parts.filter(Boolean).join("\n");
}

function bestPhotoFileId(sizes) {
  if (!Array.isArray(sizes) || sizes.length === 0) return null;
  const best = [...sizes].sort((a, b) =>
    ((Number(b.width) || 0) * (Number(b.height) || 0)) -
    ((Number(a.width) || 0) * (Number(a.height) || 0))
  ).find(item => typeof (item && item.file_id) === "string" && item.file_id);
  return best ? best.file_id : null;
}

function mediaInput(type, source, hasSpoiler = false) {
  const fileId = Array.isArray(source)
    ? bestPhotoFileId(source)
    : (typeof (source && source.file_id) === "string" ? source.file_id : null);
  if (!fileId) throw new Error("رسانه Rich فاقد file_id معتبر است.");

  const result: Record<string, any> = { type, media: fileId };
  if (hasSpoiler && ["photo", "video", "animation"].includes(type)) result.has_spoiler = true;

  if (["video", "animation"].includes(type)) {
    for (const key of ["duration", "width", "height", "supports_streaming", "start_timestamp"]) {
      if (source && source[key] != null) result[key] = source[key];
    }
    if (source && source.cover != null) {
      const coverId = typeof source.cover === "string"
        ? source.cover
        : (Array.isArray(source.cover)
          ? bestPhotoFileId(source.cover)
          : (typeof source.cover.file_id === "string" ? source.cover.file_id : null));
      if (coverId) result.cover = coverId;
    }
  } else if (type === "audio") {
    for (const key of ["duration", "performer", "title"]) {
      if (source && source[key] != null) result[key] = source[key];
    }
  } else if (type === "voice_note" && source && source.duration != null) {
    result.duration = source.duration;
  } else if (type === "document" && source && source.disable_content_type_detection != null) {
    result.disable_content_type_detection = source.disable_content_type_detection;
  }

  return result;
}

function normalizeBlock(block, depth, state) {
  if (!isObject(block) || typeof block.type !== "string") {
    throw new Error("یکی از بلوک‌های Rich ساختار معتبری ندارد.");
  }
  if (depth > MAX_RICH_DEPTH) throw new Error("عمق تو‌در‌تویی محتوای Rich از حد مجاز بیشتر است.");
  state.blockCount += 1;
  if (state.blockCount > MAX_RICH_BLOCKS) throw new Error("تعداد بلوک‌های محتوای Rich بیش از ۵۰۰ است.");

  const result = clone(block);

  if (["photo", "video", "animation", "audio", "document", "voice_note"].includes(block.type)) {
    state.mediaCount += 1;
    if (state.mediaCount > MAX_RICH_MEDIA) throw new Error("تعداد رسانه‌های محتوای Rich بیش از ۵۰ است.");
    const hasSpoiler = Boolean(block.has_spoiler);

    if (block.type === "photo") result.photo = mediaInput("photo", block.photo, hasSpoiler);
    if (block.type === "video") result.video = mediaInput("video", block.video, hasSpoiler);
    if (block.type === "animation") result.animation = mediaInput("animation", block.animation, hasSpoiler);
    if (block.type === "audio") result.audio = mediaInput("audio", block.audio, false);
    if (block.type === "document") result.document = mediaInput("document", block.document, false);
    if (block.type === "voice_note") result.voice_note = mediaInput("voice_note", block.voice_note, false);
    delete result.has_spoiler;
  }

  if (Array.isArray(block.blocks)) {
    result.blocks = block.blocks.map(child => normalizeBlock(child, depth + 1, state));
  }

  if (Array.isArray(block.items)) {
    result.items = block.items.map(item => {
      if (!isObject(item)) throw new Error("یکی از اعضای فهرست Rich ساختار نامعتبر دارد.");
      state.blockCount += 1;
      if (state.blockCount > MAX_RICH_BLOCKS) throw new Error("تعداد بلوک‌های محتوای Rich بیش از ۵۰۰ است.");
      const next = clone(item);
      delete next.label;
      if (Array.isArray(item.blocks)) {
        next.blocks = item.blocks.map(child => normalizeBlock(child, depth + 1, state));
      }
      return next;
    });
  }

  if (Array.isArray(block.cells)) {
    state.blockCount += block.cells.length;
    if (state.blockCount > MAX_RICH_BLOCKS) throw new Error("تعداد بلوک‌های محتوای Rich بیش از ۵۰۰ است.");
    result.cells = clone(block.cells);
  }
  if (Array.isArray(block.buttons)) result.buttons = clone(block.buttons);
  if (block.caption) result.caption = clone(block.caption);
  if (block.credit) result.credit = clone(block.credit);
  if (block.text != null) result.text = clone(block.text);
  return result;
}

export function parseTelegramRichMessage(richMessage) {
  try {
    if (!isObject(richMessage) || !Array.isArray(richMessage.blocks) || richMessage.blocks.length === 0) {
      return { error: "ساختار پیام غنی تلگرام خالی یا نامعتبر است." };
    }

    const state = { blockCount: 0, mediaCount: 0 };
    const blocks = richMessage.blocks.map(block => normalizeBlock(block, 1, state));
    const text = richMessage.blocks.map(blockToPlain).filter(Boolean).join("\n\n");

    if (text.length > MAX_RICH_TEXT_LENGTH) {
      return { error: "متن پیام Rich از حد ۳۲۷۶۸ نویسه بیشتر است." };
    }

    return {
      blocks,
      text,
      is_rtl: Boolean(richMessage.is_rtl),
      media_count: state.mediaCount,
      block_count: state.blockCount
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "پردازش پیام Rich ناموفق بود." };
  }
}

function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#([0-9]+);/g, (_match, code) => String.fromCodePoint(parseInt(code, 10)));
}

function htmlAttribute(attributes, name) {
  const pattern = name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))";
  const match = String(attributes || "").match(new RegExp(pattern, "i"));
  return match ? decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? "") : "";
}

function normalizeRichChildren(children) {
  if (children.length === 0) return "";
  if (children.length === 1) return children[0];
  return children;
}

function wrapHtmlRichText(frame) {
  const text = normalizeRichChildren(frame.children);
  const plain = richTextToPlain(text);
  switch (frame.tag) {
    case "b":
    case "strong": return { type: "bold", text };
    case "i":
    case "em": return { type: "italic", text };
    case "u": return { type: "underline", text };
    case "s":
    case "strike":
    case "del": return { type: "strikethrough", text };
    case "tg-spoiler": return { type: "spoiler", text };
    case "code":
    case "pre": return { type: "code", text };
    case "a": {
      const url = htmlAttribute(frame.attributes, "href");
      return url ? { type: "url", text, url } : text;
    }
    case "tg-emoji": {
      const id = htmlAttribute(frame.attributes, "emoji-id");
      return id ? { type: "custom_emoji", custom_emoji_id: id, alternative_text: plain } : text;
    }
    default: return text;
  }
}

function htmlToRichText(html) {
  const root = { tag: null, children: [] };
  const stack = [root];
  const tokens = /<\/?([a-z][a-z0-9-]*)\b([^>]*)>|([^<]+)|</gi;
  let match;

  while ((match = tokens.exec(String(html || ""))) !== null) {
    if (match[3] !== undefined) {
      stack[stack.length - 1].children.push(decodeHtmlEntities(match[3]));
      continue;
    }
    if (match[1] === undefined) {
      stack[stack.length - 1].children.push("<");
      continue;
    }

    const fullTag = match[0];
    const tag = match[1].toLowerCase();
    const attributes = match[2] || "";
    const isClosing = fullTag.startsWith("</");
    const isSelfClosing = /\/\s*>$/.test(fullTag) || ["br", "hr"].includes(tag);

    if (isClosing) {
      let index = -1;
      for (let cursor = stack.length - 1; cursor > 0; cursor -= 1) {
        if (stack[cursor].tag === tag) {
          index = cursor;
          break;
        }
      }
      if (index > 0) {
        while (stack.length - 1 >= index) {
          const frame = stack.pop();
          stack[stack.length - 1].children.push(wrapHtmlRichText(frame));
        }
      }
      continue;
    }

    if (tag === "br") {
      stack[stack.length - 1].children.push("\n");
      continue;
    }
    if (tag === "hr") continue;

    const frame = { tag, attributes, children: [] };
    if (isSelfClosing) {
      stack[stack.length - 1].children.push(wrapHtmlRichText(frame));
    } else {
      stack.push(frame);
    }
  }

  while (stack.length > 1) {
    const frame = stack.pop();
    stack[stack.length - 1].children.push(wrapHtmlRichText(frame));
  }
  return normalizeRichChildren(root.children);
}

function appendedHtmlToBlocks(html) {
  const value = String(html || "").trim();
  if (!value) return [];

  const quote = value.match(/^<blockquote(\s+expandable)?>([\s\S]*)<\/blockquote>$/i);
  if (quote) {
    return [{
      type: quote[1] ? "expandable_blockquote" : "blockquote",
      blocks: [{ type: "paragraph", text: htmlToRichText(quote[2]) }]
    }];
  }

  return [{ type: "paragraph", text: htmlToRichText(value) }];
}

export function buildTelegramRichMessage(messageData, appendedHtml = "") {
  const blocks = Array.isArray(messageData.rich_blocks) ? clone(messageData.rich_blocks) : [];
  const appended = appendedHtmlToBlocks(appendedHtml);
  if (blocks.length + appended.length > MAX_RICH_BLOCKS) {
    throw new Error("افزودن امضا یا کپشن باعث عبور محتوای Rich از ۵۰۰ بلوک می‌شود.");
  }
  return { blocks: [...blocks, ...appended], is_rtl: Boolean(messageData.is_rtl) };
}
