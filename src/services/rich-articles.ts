import { buildTelegramRichMessage } from "./telegram-rich.ts";

const MAX_RICH_MESSAGE_LENGTH = 32768;

function detectRtl(text) {
  const withoutTags = text
    .replace(/<pre[\s\S]*?<\/pre>/gi, "")
    .replace(/<code[\s\S]*?<\/code>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .trim();
  const rtlMatches = withoutTags.match(/[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/g) || [];
  const ltrMatches = withoutTags.match(/[a-zA-Z]/g) || [];
  return rtlMatches.length > 0 && (
    rtlMatches.length >= ltrMatches.length ||
    /^[\s\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/.test(withoutTags)
  );
}

function mapRichMedia(html) {
  const media = [];
  const ids = new Map();
  let nextId = 1;
  const transformed = html.replace(
    /tg:\/\/(photo|video|audio|document)\?id=([^"' \s>]+)/gi,
    (_match, rawType, rawId) => {
      const type = rawType.toLowerCase();
      const key = type + ":" + rawId;
      let id = ids.get(key);
      if (!id) {
        id = "m_" + type.charAt(0) + "_" + nextId++;
        ids.set(key, id);
        media.push({ id, media: { type, media: rawId } });
      }
      return "tg://" + type + "?id=" + id;
    }
  );
  return { html: transformed, media: media.length ? media : undefined };
}

export function parseRichArticle(rawContent) {
  if (typeof rawContent !== "string") return null;
  let html = rawContent.trim();
  const directive = html.match(/^#article(?:\s+|$)/i);
  if (!directive) return null;
  html = html.slice(directive[0].length).trim();

  let explicitRtl = null;
  const direction = html.match(/^#(rtl|ltr)\s*/i);
  if (direction) {
    explicitRtl = direction[1].toLowerCase() === "rtl";
    html = html.slice(direction[0].length).trim();
  }
  const commentDirection = html.match(/^<!--\s*(rtl|ltr)\s*-->/i);
  if (commentDirection) {
    if (explicitRtl === null) explicitRtl = commentDirection[1].toLowerCase() === "rtl";
    html = html.slice(commentDirection[0].length).trim();
  }

  html = html
    .replace(/^<!DOCTYPE[^>]*>/i, "")
    .replace(/^<html[^>]*>/i, "")
    .replace(/<\/html>\s*$/i, "")
    .replace(/^<head>[\s\S]*?<\/head>/i, "")
    .replace(/^<body[^>]*>/i, "")
    .replace(/<\/body>\s*$/i, "")
    .trim();

  if (!html) return { error: "محتوای مقاله خالی است." };
  if (html.length > MAX_RICH_MESSAGE_LENGTH) {
    return { error: "حجم مقاله بیش از حد مجاز است (حداکثر ۳۲۷۶۸ نویسه)." };
  }

  const mapped = mapRichMedia(html);
  return {
    html: mapped.html,
    media: mapped.media,
    is_rtl: explicitRtl === null ? detectRtl(html) : explicitRtl
  };
}

export function buildRichMessage(messageData, appendedHtml = "") {
  if (Array.isArray(messageData.rich_blocks)) return buildTelegramRichMessage(messageData, appendedHtml);
  const html = [messageData.rich_html, appendedHtml].filter(Boolean).join("\n\n");
  const richMessage: any = { html, is_rtl: Boolean(messageData.is_rtl) };
  if (Array.isArray(messageData.rich_media) && messageData.rich_media.length) {
    richMessage.media = messageData.rich_media;
  }
  return richMessage;
}
