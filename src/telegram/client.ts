// @ts-nocheck
import { MAX_CAPTION_LEN } from "../constants.ts";
import { sleep, stripHtml } from "../utils/text.ts";
const TG_API = "https://api.telegram.org/bot";

export async function tgRequest(method, payload, env) {
  const url = `${TG_API}${env.BOT_TOKEN}/${method}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
                            signal: controller.signal
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      console.error(`TG HTTP error: ${res.status} for ${method}`);
      return { ok: false, error_code: res.status, description: "HTTP Error" };
    }
    const data = await res.json();
    if (!data.ok) {
      console.error(`TG API error: ${data.error_code} ${data.description} for ${method}`);
      return {
        ok: false,
        error_code: data.error_code,
        description: data.description,
        parameters: data.parameters
      };
    }
    return data;
  } catch (e) {
    clearTimeout(timeoutId);
    console.error(`TG fetch error: ${e.message} for ${method}`);
    return { ok: false, error: e.message };
  }
}

export async function safeTgCall(fn, maxRetries = 2) {
  let lastRes = { ok: false };
  for (let i = 0; i <= maxRetries; i++) {
    lastRes = await fn();
    if (lastRes && lastRes.ok) return lastRes;
    if (lastRes && lastRes.error_code === 429) {
      const retryAfter = (lastRes.parameters && lastRes.parameters.retry_after) || 1;
      await sleep((retryAfter + 1) * 1000);
      continue;
    }
    return lastRes;
  }
  return lastRes;
}

export function isParseError(desc) {
  if (!desc) return false;
  const d = desc.toLowerCase();
  return d.includes("can't parse entities")
  || d.includes("can't find end")
  || d.includes("unsupported start tag")
  || d.includes("unmatched end tag");
}

export async function sendMessage(chatId, text, replyMarkup, env, replyToMessageId = undefined, parseMode = undefined) {
  const payload = { chat_id: chatId, text: text };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (replyToMessageId) payload.reply_parameters = { message_id: Number(replyToMessageId) };
  if (parseMode) payload.parse_mode = parseMode;

  const res = await safeTgCall(() => tgRequest("sendMessage", payload, env));
  if (!res.ok && parseMode === "HTML" && isParseError(res.description)) {
    const plain = stripHtml(text);
    const fallback = { chat_id: chatId, text: plain };
    if (replyMarkup) fallback.reply_markup = replyMarkup;
    if (replyToMessageId) fallback.reply_to_message_id = replyToMessageId;
    return safeTgCall(() => tgRequest("sendMessage", fallback, env));
  }
  return res;
}

export async function sendMedia(chatId, mediaType, fileId, caption, replyMarkup, env, replyToMessageId = undefined, parseMode = undefined) {
  const methodMap = {
    photo: "sendPhoto", video: "sendVideo", document: "sendDocument",
    audio: "sendAudio", voice: "sendVoice", animation: "sendAnimation"
  };
  const method = methodMap[mediaType];
  if (!method) return { ok: false, error: "Unsupported media type" };

  const payload = { chat_id: chatId };
  if (caption) payload.caption = caption.substring(0, MAX_CAPTION_LEN);
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (replyToMessageId) payload.reply_parameters = { message_id: Number(replyToMessageId) };
  if (parseMode) payload.parse_mode = parseMode;

  if (method === "sendPhoto") payload.photo = fileId;
  else if (method === "sendVideo") payload.video = fileId;
  else if (method === "sendDocument") payload.document = fileId;
  else if (method === "sendAudio") payload.audio = fileId;
  else if (method === "sendVoice") payload.voice = fileId;
  else if (method === "sendAnimation") payload.animation = fileId;

  const res = await safeTgCall(() => tgRequest(method, payload, env));
  if (!res.ok && parseMode === "HTML" && isParseError(res.description)) {
    const plain = stripHtml(caption || "");
    delete payload.parse_mode;
    payload.caption = plain.substring(0, MAX_CAPTION_LEN);
    return safeTgCall(() => tgRequest(method, payload, env));
  }
  return res;
}

export async function sendMediaGroup(chatId, files, caption, env, replyToMessageId = undefined) {
  const validTypes = ["photo", "video", "document", "audio"];
  const valid = files.filter(f => validTypes.includes(f.type));
  if (valid.length === 0) return { ok: false, error: "No valid media for album" };

  const chunks = [];
  for (let i = 0; i < valid.length; i += 10) chunks.push(valid.slice(i, i + 10));

  let lastRes = null;
  for (let i = 0; i < chunks.length; i++) {
    const media = chunks[i].map((f, idx) => {
      const item = { type: f.type, media: f.file_id };
      if (i === 0 && idx === 0 && caption) item.caption = caption.substring(0, MAX_CAPTION_LEN);
      return item;
    });
    const payload = { chat_id: chatId, media: media };
    if (i === 0 && replyToMessageId) payload.reply_parameters = { message_id: Number(replyToMessageId) };
    if (i === 0 && caption) payload.parse_mode = "HTML";
    lastRes = await safeTgCall(() => tgRequest("sendMediaGroup", payload, env));
    if (!lastRes.ok && lastRes.error_code && isParseError(lastRes.description)) {
      // fallback: strip HTML
      if (media[0] && media[0].caption) media[0].caption = stripHtml(media[0].caption);
      delete payload.parse_mode;
      lastRes = await safeTgCall(() => tgRequest("sendMediaGroup", payload, env));
    }
    if (i < chunks.length - 1) await sleep(150);
  }
  return lastRes;
}

export async function editMessageCaption(chatId, messageId, caption, replyMarkup, env) {
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    caption: (caption || "").substring(0, MAX_CAPTION_LEN),
    parse_mode: "HTML"
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = await tgRequest("editMessageCaption", payload, env);
  if (!res.ok && isParseError(res.description)) {
    delete payload.parse_mode;
    payload.caption = stripHtml(caption || "").substring(0, MAX_CAPTION_LEN);
    return tgRequest("editMessageCaption", payload, env);
  }
  return res;
}

export async function editMessageText(chatId, messageId, text, replyMarkup, env) {
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text: text,
    parse_mode: "HTML"
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = await tgRequest("editMessageText", payload, env);
  if (!res.ok && isParseError(res.description)) {
    delete payload.parse_mode;
    payload.text = stripHtml(text);
    return tgRequest("editMessageText", payload, env);
  }
  return res;
}

export async function answerCallbackQuery(callbackQueryId, text, env) {
  return tgRequest("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text: text || ""
  }, env);
}

export async function getChatMember(chatId, userId, env) {
  return tgRequest("getChatMember", { chat_id: chatId, user_id: userId }, env);
}

// ============================================================
//  Database
// ============================================================


export async function sendRichMessage(chatId, richMessage, replyMarkup, env, replyToMessageId) {
  const payload = { chat_id: chatId, rich_message: richMessage };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (replyToMessageId) payload.reply_parameters = { message_id: replyToMessageId };
  return safeTgCall(() => tgRequest("sendRichMessage", payload, env));
}

export async function editRichMessage(chatId, messageId, richMessage, replyMarkup, env) {
  const payload = { chat_id: chatId, message_id: messageId, rich_message: richMessage };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return safeTgCall(() => tgRequest("editMessageText", payload, env));
}
