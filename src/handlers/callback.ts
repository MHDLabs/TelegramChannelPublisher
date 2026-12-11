// @ts-nocheck
import { STATES } from "../constants.ts";
import { isGlobalCallbackAction } from "../utils/callback-actions.ts";
import { cleanTextForHashtags, getMainKeyboard, generateHashtags } from "../services/content.ts";
import { createUser, dbGet, dbRun, getUser, updateUserState } from "../repositories/database.ts";
import { answerCallbackQuery, sendMessage, tgRequest } from "../telegram/client.ts";
import { deleteDraftPreview, editPreviewMessage, getDraftTextForHashtags, publishDraft } from "../services/publishing.ts";
import { stripHtml } from "../utils/text.ts";

export async function handleCallback(update, env) {
  const cb = update.callback_query;
  if (!cb || !cb.from || !cb.message) return;

  const chatId = cb.from.id.toString();
  const ownerId = (env.OWNER_ID || "").toString();
  const role = chatId === ownerId ? "owner" : "user";

  let user = await getUser(env, chatId);
  if (!user) {
    await createUser(env, chatId, role);
    user = await getUser(env, chatId);
  }

  if (user.is_banned && chatId !== ownerId) {
    await answerCallbackQuery(cb.id, "🚫 شما مسدود شده‌اید.", env);
    return;
  }

  const data = cb.data;
  if (!data) {
    await answerCallbackQuery(cb.id, "❓ عملیات ناشناخته.", env);
    return;
  }

  if (data.startsWith("set_")) {
    const target = data.split("_")[1];
    if (target === "cap") {
      const newMode = user.caption_mode === "auto" ? "manual" : "auto";
      await dbRun(env, "UPDATE users SET caption_mode = ? WHERE id = ?", [newMode, chatId]);
      user.caption_mode = newMode;
    } else if (target === "tag") {
      const newMode = user.hashtag_mode === "auto" ? "manual" : "auto";
      await dbRun(env, "UPDATE users SET hashtag_mode = ? WHERE id = ?", [newMode, chatId]);
      user.hashtag_mode = newMode;
    }
    const settings_keyboard = {
      inline_keyboard: [[
        { text: `کپشن: ${user.caption_mode === "auto" ? "✅ خودکار" : "❌ دستی"}`, callback_data: "set_cap" },
        { text: `هشتگ: ${user.hashtag_mode === "auto" ? "✅ خودکار" : "❌ دستی"}`, callback_data: "set_tag" }
      ]]
    };
    await answerCallbackQuery(cb.id, "✅ تنظیمات بروزرسانی شد.", env);
    await tgRequest("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: cb.message.message_id,
      reply_markup: settings_keyboard
    }, env);
    return;
  }

  const parts = data.split("_");
  const action = parts[0];
  const draftId = parts[1];

  if (!draftId || isNaN(parseInt(draftId))) {
    await answerCallbackQuery(cb.id, "❓ عملیات نامعتبر.", env);
    return;
  }

  const isGlobalAction = isGlobalCallbackAction(action);
  if (isGlobalAction && role !== "owner") {
    await answerCallbackQuery(cb.id, "❌ غیرمجاز.", env);
    return;
  }

  const draftRow = await dbGet(env, "SELECT * FROM drafts WHERE id = ? AND user_id = ?",
                               [draftId, chatId]);
  if (!draftRow || draftRow.status !== "draft") {
    await answerCallbackQuery(cb.id, "❌ پیش‌نویس یافت نشد یا منقضی شده است.", env);
    try { await tgRequest("deleteMessage", { chat_id: chatId, message_id: cb.message.message_id }, env); } catch (e) { }
    return;
  }

  const draft = { ...draftRow, is_global: draftRow.is_global === 1 };

  if (action === "gen" || action === "regen" || action === "ggen" || action === "gregen") {
    await answerCallbackQuery(cb.id, "✨ در حال تولید هشتگ...", env);
    const plain = stripHtml(getDraftTextForHashtags(draft));
    const cleanText = cleanTextForHashtags(plain);
    if (cleanText) {
      const tags = await generateHashtags(cleanText, env);
      await dbRun(env, "UPDATE drafts SET hashtags = ? WHERE id = ?", [tags, draft.id]);
      draft.hashtags = tags;
      await editPreviewMessage(env, user, draft, draft.is_global);
    } else {
      await answerCallbackQuery(cb.id, "❌ متنی برای تولید هشتگ یافت نشد.", env);
    }
    return;
  }

  if (action === "rem" || action === "grem") {
    await dbRun(env, "UPDATE drafts SET hashtags = '' WHERE id = ?", [draft.id]);
    draft.hashtags = "";
    await editPreviewMessage(env, user, draft, draft.is_global);
    await answerCallbackQuery(cb.id, "✅ هشتگ‌ها حذف شدند.", env);
    return;
  }

  if (action === "edit" || action === "gedit") {
    await answerCallbackQuery(cb.id, "📝 کپشن جدید را ارسال کنید.", env);
    await dbRun(env, "UPDATE users SET pending_draft_id = ? WHERE id = ?", [draft.id, chatId]);
    await updateUserState(env, chatId, STATES.WAITING_CAPTION_EDIT);
    await sendMessage(chatId,
                      `📝 کپشن جدید پست #${draft.id} را ارسال کنید.\nبرای لغو /cancel را بزنید.`,
                      null, env);
    return;
  }

  if (action === "cancel" || action === "gcancel") {
    await answerCallbackQuery(cb.id, "", env);
    const updateRes = await dbRun(env,
                                  "UPDATE drafts SET status = 'cancelled', deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'",
                                  [draft.id]);
    if (updateRes.meta.changes === 0) {
      await sendMessage(chatId, "⚠️ این پست قبلاً لغو شده است.", null, env);
      return;
    }
    await deleteDraftPreview(env, chatId, draftRow);
    const cancelMsg = action === "gcancel" ? "❌ پست سراسری لغو شد." : "❌ پست لغو شد.";
    await sendMessage(chatId, cancelMsg, getMainKeyboard(user.role), env);
    return;
  }

  if (action === "pub" || action === "gpub") {
    await answerCallbackQuery(cb.id, "🚀 در حال انتشار...", env);
    const updateRes = await dbRun(env,
                                  "UPDATE drafts SET status = 'publishing' WHERE id = ? AND status = 'draft'", [draftId]);
    if (updateRes.meta.changes === 0) {
      await sendMessage(chatId, "⚠️ این پست قبلاً منتشر یا لغو شده است.",
                        getMainKeyboard(user.role), env);
      try {
        await tgRequest("deleteMessage",
                        { chat_id: chatId, message_id: cb.message.message_id }, env);
      } catch (e) { }
      return;
    }
    const freshDraft = await dbGet(env, "SELECT * FROM drafts WHERE id = ?", [draftId]);
    if (!freshDraft) return;
    freshDraft.is_global = freshDraft.is_global === 1;
    await publishDraft(env, user, freshDraft);
    return;
  }

  await answerCallbackQuery(cb.id, "❓ عملیات ناشناخته.", env);
}

// ============================================================
//  Entry
// ============================================================
