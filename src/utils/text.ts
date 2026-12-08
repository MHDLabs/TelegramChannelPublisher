import { MAX_CAPTION_LEN } from "../constants.ts";
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function parseSqliteUtc(s) {
  if (!s) return 0;
  return new Date(s.replace(" ", "T") + "Z").getTime();
}

// ============================================================
//  Text / HTML / Telegram-link helpers
// ============================================================

export function escapeHtml(s) {
  if (s == null) return "";
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

export function isTelegramUrl(url) {
  if (!url) return false;
  const u = String(url).trim().toLowerCase();
  return /^https?:\/\/(t\.me|telegram\.me|telegram\.dog|telegram\.org)(\/|$)/i.test(u)
  || /^(t\.me|telegram\.me|telegram\.dog)(\/|$)/i.test(u)
  || /^tg:\/\//i.test(u);
}

// تبدیل متن ساده به HTML با لینک‌دار کردن URLها
export function escapeAndLinkify(text) {
  if (!text) return "";
  const re = /https?:\/\/[^\s<>"']+/g;
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    out += escapeHtml(text.substring(last, m.index));
    const url = m[0];
    out += `<a href="${escapeAttr(url)}">${escapeHtml(url)}</a>`;
    last = m.index + url.length;
  }
  out += escapeHtml(text.substring(last));
  return out;
}

// پاکسازی متن ساده (بدون entity) از لینک/یوزرنیم تلگرام
export function stripTelegramPlain(text, mode) {
  if (!text) return "";
  let t = text;
  if (mode === "auto") {
    t = t.replace(/#[\w\u0600-\u06FF]+/g, "");
  }
  t = t.replace(/(^|\s)@[A-Za-z0-9_]{4,}/g, "$1");
  t = t.replace(/https?:\/\/(t\.me|telegram\.me|telegram\.dog|telegram\.org)\/[^\s]+/gi, "");
  t = t.replace(/(^|\s)(t\.me|telegram\.me|telegram\.dog)\/[^\s]+/gi, "$1");
  t = t.replace(/[ \t]+/g, " ");
  t = t.replace(/[ \t]+\n/g, "\n");
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}

// پردازش caption با entities — حذف telegram، حفظ non-telegram با anchor
export function processWithEntities(text, entities, mode) {
  const sorted = [...entities].sort((a, b) => a.offset - b.offset);
  let out = "";
  let cursor = 0;

  for (const ent of sorted) {
    const start = ent.offset;
    const end = Math.min(ent.offset + ent.length, text.length);
    if (start >= text.length) break;
    if (start > cursor) {
      const gap = text.substring(cursor, start);
      out += escapeAndLinkify(stripTelegramPlain(gap, "manual"));
    }

    const seg = text.substring(start, end);

    if (ent.type === "text_link" && ent.url) {
      if (isTelegramUrl(ent.url)) {
        // حذف کامل
      } else {
        out += `<a href="${escapeAttr(ent.url)}">${escapeHtml(seg)}</a>`;
      }
    } else if (ent.type === "url") {
      if (isTelegramUrl(seg)) {
        // حذف
      } else {
        const href = /^https?:\/\//i.test(seg) ? seg : "https://" + seg;
        out += `<a href="${escapeAttr(href)}">${escapeHtml(seg)}</a>`;
      }
    } else if (ent.type === "mention" || ent.type === "text_mention") {
      // حذف @mention
    } else if (ent.type === "hashtag" || ent.type === "cashtag") {
      if (mode === "manual") out += escapeHtml(seg);
      // auto: حذف (بعداً بازتولید می‌شود)
    } else if (ent.type === "bold") {
      out += `<b>${escapeHtml(seg)}</b>`;
    } else if (ent.type === "italic") {
      out += `<i>${escapeHtml(seg)}</i>`;
    } else if (ent.type === "underline") {
      out += `<u>${escapeHtml(seg)}</u>`;
    } else if (ent.type === "strikethrough") {
      out += `<s>${escapeHtml(seg)}</s>`;
    } else if (ent.type === "code") {
      out += `<code>${escapeHtml(seg)}</code>`;
    } else if (ent.type === "pre") {
      out += `<pre>${escapeHtml(seg)}</pre>`;
    } else if (ent.type === "spoiler") {
      out += `<tg-spoiler>${escapeHtml(seg)}</tg-spoiler>`;
    } else if (ent.type === "blockquote") {
      out += `<blockquote>${escapeHtml(seg)}</blockquote>`;
    } else {
      out += escapeHtml(seg);
    }

    cursor = end;
  }
  if (cursor < text.length) {
    out += escapeAndLinkify(stripTelegramPlain(text.substring(cursor), "manual"));
  }

  out = out.replace(/[ \t]+/g, " ");
  out = out.replace(/[ \t]+\n/g, "\n");
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

// تابع اصلی: از متن خام + entities، HTML امن می‌سازد
export function processUserText(rawText, entities, mode) {
  if (!rawText) return "";
  if (entities && entities.length > 0) {
    return processWithEntities(rawText, entities, mode);
  }
  const cleaned = stripTelegramPlain(rawText, mode);
  return escapeAndLinkify(cleaned);
}

// برای تولید هشتگ: HTML را حذف کن
export function stripHtml(html) {
  if (!html) return "";
  return html.replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

// ============================================================
//  Caption splitting / preview truncation (HTML-aware)
// ============================================================

export function safeTruncateHtml(html, maxLen) {
  if (!html) return "";
  if (html.length <= maxLen) return html;
  let cut = maxLen;
  const lt = html.lastIndexOf("<", cut);
  const gt = html.lastIndexOf(">", cut);
  if (lt > gt) cut = lt;
  const before = html.substring(0, cut);
  const opens = (before.match(/<a\s/g) || []).length;
  const closes = (before.match(/<\/a>/g) || []).length;
  if (opens > closes) {
    const lastOpen = before.lastIndexOf("<a ");
    if (lastOpen > 0) cut = lastOpen;
  }
  return html.substring(0, cut);
}

export function previewCaption(caption) {
  if (!caption) return "";
  if (caption.length <= MAX_CAPTION_LEN - 60) return caption;
  const note = "\n\n⚠️ کپشن بلند است؛ متن کامل به‌صورت پیام جداگانه ارسال می‌شود.";
  const budget = MAX_CAPTION_LEN - note.length - 5;
  return safeTruncateHtml(caption, budget) + note;
}

export function splitHtml(html, maxLen) {
  const chunks = [];
  let rem = html;
  while (rem.length > maxLen) {
    let cut = maxLen;
    const nl = rem.lastIndexOf("\n", maxLen);
    if (nl > maxLen / 2) cut = nl;
    else {
      const sp = rem.lastIndexOf(" ", maxLen);
      if (sp > maxLen / 2) cut = sp;
    }
    const lt = rem.lastIndexOf("<", cut);
    const gt = rem.lastIndexOf(">", cut);
    if (lt > gt) cut = lt;
    const before = rem.substring(0, cut);
    const opens = (before.match(/<a\s/g) || []).length;
    const closes = (before.match(/<\/a>/g) || []).length;
    if (opens > closes) {
      const lastOpen = before.lastIndexOf("<a ");
      if (lastOpen > maxLen / 4) cut = lastOpen;
    }
    if (cut <= 0) cut = maxLen;
    chunks.push(rem.substring(0, cut));
    rem = rem.substring(cut).replace(/^\s+/, "");
  }
  if (rem) chunks.push(rem);
  return chunks;
}

// ============================================================
//  Telegram API
// ============================================================
