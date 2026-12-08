// @ts-nocheck
import { MAX_CAPTION_LEN, MAX_TEXT_LEN } from "../constants.ts";
import { dbAll, dbGet, dbRun } from "../repositories/database.ts";
import { editMessageCaption, editMessageText, editRichMessage, sendMedia, sendMediaGroup, sendMessage, sendRichMessage, tgRequest } from "../telegram/client.ts";
import { cleanTextForHashtags, composeCaption, getMainKeyboard, getPreviewKeyboard, generateHashtags, parseDraftMessage } from "./content.ts";
import { previewCaption, sleep, splitHtml, stripHtml } from "../utils/text.ts";
import { buildRichMessage } from "./rich-articles.ts";

export async function sendMediaWithSmartCaption(chatId, msgData, finalCaption, replyMarkup, env) {
  const isAlbum = msgData.is_album;
  const files = msgData.files || [];
  if (msgData.is_rich) return await sendRichMessage(chatId, buildRichMessage(msgData, finalCaption), replyMarkup, env);

  // متن‌تنها
  if (msgData.is_text_only || files.length === 0) {
    const chunks = splitHtml(finalCaption || "بدون متن", MAX_TEXT_LEN);
    let firstRes = null;
    for (let i = 0; i < chunks.length; i++) {
      const r = await sendMessage(chatId, chunks[i],
                                  i === chunks.length - 1 ? replyMarkup : null, env, null, "HTML");
      if (i === 0) firstRes = r;
      if (i < chunks.length - 1) await sleep(80);
    }
    return firstRes;
  }

  // مدیا با کپشن کوتاه
  if ((finalCaption || "").length <= MAX_CAPTION_LEN) {
    if (isAlbum) return await sendMediaGroup(chatId, files, finalCaption, env);
    const f = files[0];
    return await sendMedia(chatId, f.type, f.file_id, finalCaption, replyMarkup, env, null, "HTML");
  }

  // مدیا با کپشن بلند → مدیا بدون کپشن، سپس کپشن به‌صورت پیام
  let mediaRes;
  if (isAlbum) mediaRes = await sendMediaGroup(chatId, files, null, env);
  else {
    const f = files[0];
    mediaRes = await sendMedia(chatId, f.type, f.file_id, null, null, env);
  }

  let replyToId = null;
  if (mediaRes && mediaRes.ok) {
    if (Array.isArray(mediaRes.result) && mediaRes.result[0])
      replyToId = mediaRes.result[0].message_id;
    else if (mediaRes.result && mediaRes.result.message_id)
      replyToId = mediaRes.result.message_id;
  }

  const chunks = splitHtml(finalCaption, MAX_TEXT_LEN);
  for (let i = 0; i < chunks.length; i++) {
    await sendMessage(chatId, chunks[i],
                      i === chunks.length - 1 ? replyMarkup : null,
                      env, i === 0 ? replyToId : null, "HTML");
    if (i < chunks.length - 1) await sleep(80);
  }
  return mediaRes;
}

// ============================================================
//  Preview
// ============================================================

async function getDraftMessageData(env, draft) {
  const msgData = parseDraftMessage(draft.message);
  if (draft.media_group_id) {
    const albumItems = await dbAll(env,
      "SELECT type, file_id FROM draft_album_items WHERE draft_id = ? ORDER BY message_id ASC",
      [draft.id]);
    if (albumItems.length > 0) {
      msgData.files = albumItems;
      msgData.is_album = true;
      msgData.is_text_only = false;
    }
  }
  return msgData;
}

export async function sendPreview(env, user, draft, isGlobal) {
  const fullCaption = composeCaption(draft.caption, draft.hashtags, user.signature, user.signature_enabled);
  const finalCaption = previewCaption(fullCaption);
  const keyboard = getPreviewKeyboard(!!draft.hashtags, isGlobal, draft.id);
  const msgData = await getDraftMessageData(env, draft);

  let res;
  if (msgData.is_rich) {
    res = await sendRichMessage(user.id, buildRichMessage(msgData, fullCaption), keyboard, env, draft.original_message_id);
  } else if (msgData.is_album) {
    const text = `🖼 آلبوم دریافت شد (${msgData.files.length} فایل).\n\n${finalCaption}`;
    res = await sendMessage(user.id, text, keyboard, env, draft.original_message_id, "HTML");
  } else if (msgData.is_text_only || msgData.files.length === 0) {
    res = await sendMessage(user.id, finalCaption || "بدون متن", keyboard, env, draft.original_message_id, "HTML");
  } else {
    const file = msgData.files[0];
    res = await sendMedia(user.id, file.type, file.file_id, finalCaption, keyboard, env, draft.original_message_id, "HTML");
  }

  if (res && res.ok) {
    const previewId = res.result.message_id;
    msgData.preview_id = previewId;
    const updatedMsg = JSON.stringify(msgData);
    await dbRun(env, "UPDATE drafts SET message = ?, preview_message_id = ? WHERE id = ?",
                [updatedMsg, previewId, draft.id]);
    draft.message = updatedMsg;
    draft.preview_message_id = previewId;
    return true;
  }
  await sendMessage(user.id, "❌ خطا در ارسال پیش‌نمایش.", getMainKeyboard(user.role), env);
  return false;
}

export async function editPreviewMessage(env, user, draft, isGlobal) {
  const fullCaption = composeCaption(draft.caption, draft.hashtags, user.signature, user.signature_enabled);
  const finalCaption = previewCaption(fullCaption);
  const keyboard = getPreviewKeyboard(!!draft.hashtags, isGlobal, draft.id);
  const msgData = await getDraftMessageData(env, draft);

  if (!msgData.preview_id && draft.preview_message_id) {
    msgData.preview_id = parseInt(draft.preview_message_id, 10);
  }
  if (!msgData.preview_id) return await sendPreview(env, user, draft, isGlobal);

  try {
    let res;
    if (msgData.is_rich) {
      res = await editRichMessage(user.id, msgData.preview_id, buildRichMessage(msgData, fullCaption), keyboard, env);
    } else if (msgData.is_album || msgData.is_text_only || msgData.files.length === 0) {
      const text = msgData.is_album
      ? `🖼 آلبوم دریافت شد (${msgData.files.length} فایل).\n\n${finalCaption}`
      : (finalCaption || "بدون متن");
      res = await editMessageText(user.id, msgData.preview_id, text, keyboard, env);
    } else {
      res = await editMessageCaption(user.id, msgData.preview_id, finalCaption, keyboard, env);
    }
    if (res && res.ok) return res;

    if (res && (res.error_code === 400 || (res.description || "").includes("message to edit not found"))) {
      await dbRun(env, "UPDATE drafts SET preview_message_id = NULL WHERE id = ?", [draft.id]);
      msgData.preview_id = null;
      await dbRun(env, "UPDATE drafts SET message = ? WHERE id = ?", [JSON.stringify(msgData), draft.id]);
      draft.message = JSON.stringify(msgData);
      return await sendPreview(env, user, draft, isGlobal);
    }
    return res;
  } catch (e) {
    console.error("Edit preview error", e);
    return await sendPreview(env, user, draft, isGlobal);
  }
}

// ============================================================
//  Media detection
// ============================================================

export function getMediaType(msg) {
  if (msg.photo && msg.photo.length > 0) return "photo";
  if (msg.video) return "video";
  if (msg.document) return "document";
  if (msg.audio) return "audio";
  if (msg.voice) return "voice";
  if (msg.animation) return "animation";
  return null;
}

export function getFileId(msg, type) {
  if (!type) return null;
  if (type === "photo") return msg.photo[msg.photo.length - 1].file_id;
  return msg[type] ? msg[type].file_id : null;
}

// ============================================================
//  Publish
// ============================================================

export async function publishDraft(env, user, draft) {
  const isGlobal = draft.is_global === 1 || draft.is_global === true;
  const channels = isGlobal
  ? await dbAll(env, "SELECT * FROM channels WHERE is_active = 1", [])
  : await dbAll(env, "SELECT * FROM channels WHERE user_id = ? AND is_active = 1", [user.id]);

  if (channels.length === 0) {
    await sendMessage(user.id,
                      isGlobal ? "❌ هیچ کانال فعالی در سطح کل وجود ندارد." : "❌ شما هیچ کانال فعالی ندارید.",
                      getMainKeyboard(user.role), env);
    await dbRun(env, "UPDATE drafts SET status = 'failed' WHERE id = ?", [draft.id]);
    return;
  }

  const msgData = await getDraftMessageData(env, draft);
  const finalCaption = composeCaption(draft.caption, draft.hashtags, user.signature, user.signature_enabled);
  let successCount = 0;
  let failCount = 0;

  for (const ch of channels) {
    try {
      const res = await sendMediaWithSmartCaption(ch.chat_id, msgData, finalCaption, null, env);
      if (res && res.ok) {
        const tgMsgId = Array.isArray(res.result)
        ? (res.result[0] && res.result[0].message_id) || ""
        : (res.result && res.result.message_id) || "";
        await dbRun(env,
                    "INSERT INTO posts (user_id, channel_id, draft_id, telegram_message_id, status) VALUES (?, ?, ?, ?, ?)",
                    [user.id, ch.id, draft.id, tgMsgId.toString(), "success"]);
        successCount++;
      } else {
        failCount++;
      }
    } catch (e) {
      console.error("Publish error", e);
      failCount++;
    }
    await sleep(120);
  }

  const finalStatus = successCount > 0 ? "published" : "failed";
  await dbRun(env, "UPDATE drafts SET status = ?, published_at = CURRENT_TIMESTAMP WHERE id = ?",
              [finalStatus, draft.id]);

  let statusMsg = "";
  if (successCount > 0 && failCount === 0)
    statusMsg = `✅ ${isGlobal ? "سراسری " : ""}با موفقیت منتشر شد!\nتعداد: ${successCount}`;
  else if (successCount > 0 && failCount > 0)
    statusMsg = `⚠️ انتشار ناقص!\nموفق: ${successCount}\nناموفق: ${failCount}`;
  else
    statusMsg = `❌ انتشار ناموفق!\nناموفق: ${failCount}`;
  await sendMessage(user.id, statusMsg, getMainKeyboard(user.role), env);

  if (successCount > 0 && msgData.preview_id) {
    try {
      await tgRequest("deleteMessage", { chat_id: user.id, message_id: msgData.preview_id }, env);
    } catch (e) { }
  }
}

export async function autoGenerateTags(env, user, draft, isGlobal) {
  try {
    const plain = stripHtml(draft.caption);
    const cleanText = cleanTextForHashtags(plain);
    if (!cleanText) return;
    const tags = await generateHashtags(cleanText, env);
    if (tags) {
      await dbRun(env, "UPDATE drafts SET hashtags = ? WHERE id = ?", [tags, draft.id]);
      const fresh = await dbGet(env, "SELECT * FROM drafts WHERE id = ?", [draft.id]);
      if (fresh) await editPreviewMessage(env, user, fresh, isGlobal);
    }
  } catch (e) {
    console.error("Auto tag gen error", e);
  }
}

// ============================================================
//  Message handler
// ============================================================
