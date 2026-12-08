// @ts-nocheck
import { STATES, STATE_TTL_MS } from "../constants.ts";
import { parseSqliteUtc, processFormattedText, processUserText, sleep, stripHtml } from "../utils/text.ts";
import { createUser, dbAll, dbGet, dbRun, getUser, updateUserState } from "../repositories/database.ts";
import { getChatMember, sendMessage, tgRequest } from "../telegram/client.ts";
import { getMainKeyboard, parseDraftMessage } from "../services/content.ts";
import { autoGenerateTags, editPreviewMessage, getFileId, getMediaType, sendPreview } from "../services/publishing.ts";
import { parseRichArticle } from "../services/rich-articles.ts";
import { parseTelegramRichMessage } from "../services/telegram-rich.ts";

export async function handleMessage(update, env, ctx) {
  const msg = update.message;
  if (!msg || !msg.from) return;
  if (msg.from.is_bot) return;

  const chatId = msg.from.id.toString();
  const ownerId = (env.OWNER_ID || "").toString();
  const role = chatId === ownerId ? "owner" : "user";

  let user = await getUser(env, chatId);
  if (!user) {
    await createUser(env, chatId, role);
    user = await getUser(env, chatId);
  }

  if (user.is_banned && chatId !== ownerId) {
    await sendMessage(chatId, "🚫 شما مسدود شده‌اید.", null, env);
    return;
  }

  // انقضای state
  if (user.state && user.state !== STATES.IDLE) {
    const updatedAt = parseSqliteUtc(user.state_updated_at);
    if (updatedAt && Date.now() - updatedAt > STATE_TTL_MS) {
      await updateUserState(env, chatId, STATES.IDLE);
      await dbRun(env, "UPDATE users SET pending_draft_id = NULL WHERE id = ?", [chatId]);
      user.state = STATES.IDLE;
      user.pending_draft_id = null;
    }
  }

  const rawText = msg.text || msg.caption || "";
  const cmdText = (msg.text || "").trim();
  const entities = msg.entities || msg.caption_entities || [];
  const state = user.state;

  const scheduleMatch = cmdText.match(/^\/schedule(?:@\w+)?\s+(.+)$/i);
  if (cmdText.startsWith("/schedule")) {
    const reply = msg.reply_to_message;
    const timestamp = scheduleMatch ? Date.parse(scheduleMatch[1].trim()) : NaN;
    const hasTimezone = scheduleMatch && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(scheduleMatch[1].trim());
    if (!reply || !scheduleMatch || !Number.isFinite(timestamp) || !hasTimezone) {
      await sendMessage(chatId, "🕒 روی پیش‌نمایش Reply کنید و تاریخ ISO 8601 همراه منطقه زمانی بفرستید.\nنمونه: /schedule 2026-12-09T18:30:00+03:30", getMainKeyboard(user.role), env);
      return;
    }
    const now = Date.now();
    const maxDate = now + 90 * 24 * 60 * 60 * 1000;
    if (timestamp < now + 60_000 || timestamp > maxDate) {
      await sendMessage(chatId, "⚠️ زمان انتشار باید حداقل یک دقیقه و حداکثر ۹۰ روز آینده باشد.", null, env);
      return;
    }
    const repliedId = reply.message_id.toString();
    const draft = await dbGet(env,
      "SELECT * FROM drafts WHERE user_id = ? AND status = 'draft' AND (preview_message_id = ? OR original_message_id = ?) LIMIT 1",
      [chatId, repliedId, repliedId]
    );
    if (!draft) {
      await sendMessage(chatId, "❌ پیش‌نویس فعالی برای این پیام پیدا نشد.", null, env);
      return;
    }
    const updated = await dbRun(env,
      "UPDATE drafts SET status = 'scheduled', scheduled_at = ? WHERE id = ? AND status = 'draft'",
      [new Date(timestamp).toISOString(), draft.id]
    );
    if (!updated.meta || updated.meta.changes !== 1) {
      await sendMessage(chatId, "⚠️ وضعیت پیش‌نویس تغییر کرده است؛ دوباره بررسی کنید.", null, env);
      return;
    }
    await sendMessage(chatId, "✅ انتشار زمان‌بندی شد.\nزمان انتخاب‌شده: " + new Date(timestamp).toISOString(), getMainKeyboard(user.role), env);
    return;
  }
  if (cmdText.startsWith("/unschedule")) {
    const reply = msg.reply_to_message;
    if (!reply) {
      await sendMessage(chatId, "برای لغو زمان‌بندی، روی پیام پیش‌نمایش Reply کنید و /unschedule بفرستید.", null, env);
      return;
    }
    const repliedId = reply.message_id.toString();
    const draft = await dbGet(env,
      "SELECT id FROM drafts WHERE user_id = ? AND status = 'scheduled' AND (preview_message_id = ? OR original_message_id = ?) LIMIT 1",
      [chatId, repliedId, repliedId]
    );
    if (!draft) {
      await sendMessage(chatId, "❌ پیش‌نویس زمان‌بندی‌شده پیدا نشد.", null, env);
      return;
    }
    await dbRun(env,
      "UPDATE drafts SET status = 'draft', scheduled_at = NULL WHERE id = ? AND status = 'scheduled'",
      [draft.id]
    );
    await sendMessage(chatId, "✅ زمان‌بندی لغو شد و پست دوباره به پیش‌نویس تبدیل شد.", getMainKeyboard(user.role), env);
    return;
  }


  if (Math.random() < 0.02) {
    ctx.waitUntil(
      dbRun(env,
            "UPDATE drafts SET status = 'expired' WHERE status = 'draft' AND created_at < datetime('now', '-24 hours')",
            [])
    );
  }

  if (cmdText === "/start") {
    await updateUserState(env, chatId, STATES.IDLE);
    await dbRun(env, "UPDATE users SET pending_draft_id = NULL WHERE id = ?", [chatId]);
    await sendMessage(chatId,
                      "👋 به ربات انتشار پست خوش آمدید!\nهر پیامی ارسال کنید به عنوان پست جدید ثبت می‌شود.\n\n" +
                      "دستورات:\n/start شروع مجدد\n/cancel لغو عملیات جاری",
                      getMainKeyboard(user.role), env);
    return;
  }

  if (cmdText === "/cancel") {
    await updateUserState(env, chatId, STATES.IDLE);
    await dbRun(env, "UPDATE users SET pending_draft_id = NULL WHERE id = ?", [chatId]);
    await sendMessage(chatId, "✅ عملیات لغو شد.", getMainKeyboard(user.role), env);
    return;
  }

  // ---- State handlers ----

  if (state === STATES.WAITING_BAN_USER && role === "owner") {
    const targetId = rawText.trim();
    const target = await getUser(env, targetId);
    if (target) {
      await dbRun(env, "UPDATE users SET is_banned = 1 WHERE id = ?", [targetId]);
      await sendMessage(chatId, `✅ کاربر ${targetId} مسدود شد.`, getMainKeyboard(user.role), env);
      try { await sendMessage(targetId, "🚫 شما مسدود شده‌اید.", null, env); } catch (e) { }
    } else {
      await sendMessage(chatId, "❌ کاربر یافت نشد.", getMainKeyboard(user.role), env);
    }
    await updateUserState(env, chatId, STATES.IDLE);
    return;
  }

  if (state === STATES.WAITING_BROADCAST && role === "owner") {
    const users = await dbAll(env, "SELECT id FROM users WHERE is_banned = 0", []);
    let sent = 0, failed = 0;
    for (const u of users) {
      const res = await sendMessage(u.id, `📢 پیام همگانی:\n\n${rawText}`, null, env);
      if (res && res.ok) sent++; else failed++;
      await sleep(60);
    }
    await sendMessage(chatId, `✅ پیام همگانی به ${sent} کاربر ارسال شد. ناموفق: ${failed}`,
                      getMainKeyboard(user.role), env);
    await updateUserState(env, chatId, STATES.IDLE);
    return;
  }

  if (state === STATES.WAITING_SIGNATURE) {
    if (cmdText === "/remove") {
      await dbRun(env, "UPDATE users SET signature = '', signature_enabled = 0 WHERE id = ?", [chatId]);
      await sendMessage(chatId, "✅ امضا حذف شد.", getMainKeyboard(user.role), env);
    } else {
      const formattedSignature = processFormattedText(rawText, entities);
      if (!stripHtml(formattedSignature).trim()) {
        await sendMessage(chatId, "❌ متن امضا نمی‌تواند خالی باشد.", null, env);
        return;
      }
      await dbRun(env, "UPDATE users SET signature = ?, signature_enabled = 1 WHERE id = ?",
                  ["__MHD_SIGNATURE_HTML_V1__\n" + formattedSignature, chatId]);
      await sendMessage(chatId, "✅ امضا با حفظ قالب‌بندی و لینک‌ها ذخیره شد.", getMainKeyboard(user.role), env);
    }
    await updateUserState(env, chatId, STATES.IDLE);
    return;
  }

  if (state === STATES.WAITING_CAPTION_EDIT) {
    if (!rawText.trim()) {
      await sendMessage(chatId, "❌ لطفاً متن کپشن را ارسال کنید (یا /cancel).", null, env);
      return;
    }
    const target = await dbGet(env,
                               "SELECT * FROM drafts WHERE id = ? AND user_id = ? AND status = 'draft'",
                               [user.pending_draft_id, chatId]);
    if (!target) {
      await updateUserState(env, chatId, STATES.IDLE);
      await dbRun(env, "UPDATE users SET pending_draft_id = NULL WHERE id = ?", [chatId]);
      await sendMessage(chatId, "❌ پیش‌نویس یافت نشد یا منقضی شده است.", getMainKeyboard(user.role), env);
      return;
    }
    const newCaption = processUserText(rawText, entities, user.caption_mode);
    await dbRun(env, "UPDATE drafts SET caption = ? WHERE id = ?", [newCaption, target.id]);
    target.caption = newCaption;
    await editPreviewMessage(env, user, target, target.is_global === 1);
    await sendMessage(chatId, "✅ کپشن بروزرسانی شد.", null, env);
    await updateUserState(env, chatId, STATES.IDLE);
    await dbRun(env, "UPDATE users SET pending_draft_id = NULL WHERE id = ?", [chatId]);
    return;
  }

  if (state === STATES.WAITING_CHANNEL_FORWARD) {
    let fwdChat = null;
    if (msg.forward_origin && msg.forward_origin.type === "channel") {
      fwdChat = msg.forward_origin.chat;
    } else if (msg.forward_from_chat && msg.forward_from_chat.type === "channel") {
      fwdChat = msg.forward_from_chat;
    }
    if (!fwdChat) {
      await sendMessage(chatId, "❌ لطفاً یک پیام از کانال فوروارد کنید (نه از کاربر).",
                        getMainKeyboard(user.role), env);
      await updateUserState(env, chatId, STATES.IDLE);
      return;
    }
    const existing = await dbGet(env, "SELECT * FROM channels WHERE chat_id = ? AND user_id = ?",
                                 [fwdChat.id.toString(), chatId]);
    if (existing) {
      await sendMessage(chatId, "❌ این کانال قبلاً توسط شما ثبت شده است.",
                        getMainKeyboard(user.role), env);
      await updateUserState(env, chatId, STATES.IDLE);
      return;
    }

    let isUserAdmin = false, isBotAdmin = false;
    const member = await getChatMember(fwdChat.id, chatId, env);
    if (member && member.ok &&
      (member.result.status === "administrator" || member.result.status === "creator"))
      isUserAdmin = true;

    const me = await tgRequest("getMe", {}, env);
    if (me && me.ok) {
      const botMember = await getChatMember(fwdChat.id, me.result.id, env);
      if (botMember && botMember.ok &&
        (botMember.result.status === "administrator" || botMember.result.status === "creator"))
        isBotAdmin = true;
    }

    if (!isUserAdmin || !isBotAdmin) {
      await sendMessage(chatId, "❌ هم شما و هم ربات باید در کانال ادمین باشید.",
                        getMainKeyboard(user.role), env);
      await updateUserState(env, chatId, STATES.IDLE);
      return;
    }

    await dbRun(env,
                "INSERT INTO channels (user_id, chat_id, title, username) VALUES (?, ?, ?, ?)",
                [chatId, fwdChat.id.toString(), fwdChat.title || "", fwdChat.username || ""]);
    await sendMessage(chatId, "✅ کانال ثبت شد!", getMainKeyboard(user.role), env);
    await updateUserState(env, chatId, STATES.IDLE);
    return;
  }

  if (state === STATES.WAITING_DELETE_CHANNEL) {
    const channelId = rawText.trim();
    const channel = await dbGet(env, "SELECT * FROM channels WHERE id = ? AND user_id = ?",
                                [channelId, chatId]);
    if (channel) {
      await dbRun(env, "UPDATE channels SET is_active = 0 WHERE id = ?", [channelId]);
      await sendMessage(chatId, "✅ کانال حذف شد.", getMainKeyboard(user.role), env);
    } else {
      await sendMessage(chatId, "❌ کانال یافت نشد.", getMainKeyboard(user.role), env);
    }
    await updateUserState(env, chatId, STATES.IDLE);
    return;
  }

  // ریپلای روی پیش‌نمایش برای ویرایش کپشن
  if (msg.reply_to_message) {
    const repliedMsgId = msg.reply_to_message.message_id.toString();
    let draft = await dbGet(env,
                            "SELECT * FROM drafts WHERE preview_message_id = ? AND user_id = ? AND status = 'draft'",
                            [repliedMsgId, chatId]);
    if (!draft) {
      draft = await dbGet(env,
                          "SELECT * FROM drafts WHERE original_message_id = ? AND user_id = ? AND status = 'draft'",
                          [repliedMsgId, chatId]);
    }
    if (draft) {
      if (!rawText.trim()) {
        await sendMessage(chatId, "❌ کپشن نمی‌تواند خالی باشد.", null, env);
        return;
      }
      const newCaption = processUserText(rawText, entities, user.caption_mode);
      await dbRun(env, "UPDATE drafts SET caption = ? WHERE id = ?", [newCaption, draft.id]);
      draft.caption = newCaption;
      await editPreviewMessage(env, user, draft, draft.is_global === 1);
      await sendMessage(chatId, "✅ کپشن بروزرسانی شد.", null, env);
      return;
    }
    await sendMessage(chatId, "❌ برای ویرایش کپشن، از دکمه «✏️ ویرایش کپشن» استفاده کنید.",
                      null, env);
    return;
  }

  // ---- Main menu buttons (فقط از msg.text، نه caption) ----

  if (cmdText === "➕ پست جدید") {
    await sendMessage(chatId,
                      "📨 هرگونه متن، عکس، فیلم یا فوروارد را ارسال کنید تا پیش‌نویس آن ساخته شود.",
                      null, env);
    return;
  }

  if (cmdText === "⚙️ تنظیمات") {
    const settings_keyboard = {
      inline_keyboard: [[
        { text: `کپشن: ${user.caption_mode === "auto" ? "✅ خودکار" : "❌ دستی"}`, callback_data: "set_cap" },
        { text: `هشتگ: ${user.hashtag_mode === "auto" ? "✅ خودکار" : "❌ دستی"}`, callback_data: "set_tag" }
      ]]
    };
    await sendMessage(chatId, "⚙️ تنظیمات ربات:", settings_keyboard, env);
    return;
  }

  if (cmdText === "🌍 پست سراسری" && role === "owner") {
    await updateUserState(env, chatId, STATES.WAITING_GLOBAL_POST);
    await sendMessage(chatId, "🌍 پیام یا رسانه سراسری خود را ارسال کنید.", null, env);
    return;
  }

  if (cmdText === "📡 کانال‌های من") {
    const channels = await dbAll(env,
                                 "SELECT * FROM channels WHERE user_id = ? AND is_active = 1", [chatId]);
    if (channels.length === 0) {
      await sendMessage(chatId, "❌ هیچ کانالی وجود ندارد.", getMainKeyboard(user.role), env);
      return;
    }
    let msgText = "📡 کانال‌های شما:\n";
    for (const ch of channels) msgText += `\n- ${ch.title} (@${ch.username || ch.chat_id})`;
    await sendMessage(chatId, msgText, getMainKeyboard(user.role), env);
    return;
  }

  if (cmdText === "➕ افزودن کانال") {
    await updateUserState(env, chatId, STATES.WAITING_CHANNEL_FORWARD);
    await sendMessage(chatId, "↪️ پیامی از کانال خود فوروارد کنید.", null, env);
    return;
  }

  if (cmdText === "🗑 حذف کانال") {
    const channels = await dbAll(env,
                                 "SELECT * FROM channels WHERE user_id = ? AND is_active = 1", [chatId]);
    if (channels.length === 0) {
      await sendMessage(chatId, "❌ هیچ کانالی وجود ندارد.", getMainKeyboard(user.role), env);
      return;
    }
    let msgText = "🗑 شناسه کانال برای حذف را ارسال کنید:\n";
    for (const ch of channels) msgText += `\n${ch.id}: ${ch.title}`;
    await updateUserState(env, chatId, STATES.WAITING_DELETE_CHANNEL);
    await sendMessage(chatId, msgText, null, env);
    return;
  }

  if (cmdText === "✍️ امضا") {
    await updateUserState(env, chatId, STATES.WAITING_SIGNATURE);
    await sendMessage(chatId,
                      "✍️ امضای جدید خود را ارسال کنید یا /remove را برای حذف بزنید.", null, env);
    return;
  }

  if (cmdText === "📊 آمار") {
    const posts = await dbGet(env,
                              "SELECT COUNT(*) as count FROM posts WHERE user_id = ? AND status = 'success'", [chatId]);
    const today = new Date().toISOString().split("T")[0];
    const todayPosts = await dbGet(env,
                                   "SELECT COUNT(*) as count FROM posts WHERE user_id = ? AND status = 'success' AND DATE(created_at) = ?",
                                   [chatId, today]);
    const channels = await dbGet(env,
                                 "SELECT COUNT(*) as count FROM channels WHERE user_id = ? AND is_active = 1", [chatId]);
    await sendMessage(chatId,
                      `📊 آمار شما:\nکانال‌های فعال: ${channels.count || 0}\nکل پست‌های موفق: ${posts.count || 0}\nپست‌های امروز: ${todayPosts.count || 0}`,
                      getMainKeyboard(user.role), env);
    return;
  }

  if (cmdText === "👑 کاربران" && role === "owner") {
    const users = await dbAll(env,
                              "SELECT id, is_banned FROM users ORDER BY created_at DESC LIMIT 30", []);
    let msgText = "👑 ۳۰ کاربر اخیر:\n";
    for (const u of users) msgText += `\n${u.id} ${u.is_banned ? "(مسدود)" : ""}`;
    await sendMessage(chatId, msgText, getMainKeyboard(user.role), env);
    return;
  }

  if (cmdText === "📈 آمار کل" && role === "owner") {
    const uCount = await dbGet(env, "SELECT COUNT(*) as count FROM users", []);
    const bCount = await dbGet(env, "SELECT COUNT(*) as count FROM users WHERE is_banned = 1", []);
    const cCount = await dbGet(env, "SELECT COUNT(*) as count FROM channels WHERE is_active = 1", []);
    const pCount = await dbGet(env, "SELECT COUNT(*) as count FROM posts WHERE status = 'success'", []);
    await sendMessage(chatId,
                      `📈 آمار کل:\nکاربران: ${uCount.count}\nمسدود: ${bCount.count}\nکانال‌ها: ${cCount.count}\nپست‌ها: ${pCount.count}`,
                      getMainKeyboard(user.role), env);
    return;
  }

  if (cmdText === "🚫 مسدود کردن" && role === "owner") {
    await updateUserState(env, chatId, STATES.WAITING_BAN_USER);
    await sendMessage(chatId, "🚫 شناسه کاربر برای مسدود کردن را ارسال کنید.", null, env);
    return;
  }

  if (cmdText === "📢 همگانی" && role === "owner") {
    await updateUserState(env, chatId, STATES.WAITING_BROADCAST);
    await sendMessage(chatId, "📢 متن پیام همگانی را ارسال کنید.", null, env);
    return;
  }

  if (cmdText.startsWith("/")) {
    await sendMessage(chatId, "❓ دستور ناشناخته. برای راهنما /start را بزنید.",
                      getMainKeyboard(user.role), env);
    return;
  }

  // ---- ساخت پیش‌نویس جدید ----

  const isGlobal = (state === STATES.WAITING_GLOBAL_POST && role === "owner");
  if (isGlobal) await updateUserState(env, chatId, STATES.IDLE);

  // Forwarded Telegram Rich Messages (Bot API 10.1+).
  // Their content lives in message.rich_message, not text/caption/photo/media_group_id.
  if (msg.rich_message) {
    const parsedRich = parseTelegramRichMessage(msg.rich_message);
    if (parsedRich.error) {
      await sendMessage(chatId, "❌ پردازش محتوای غنی ناموفق بود:\n" + parsedRich.error, getMainKeyboard(user.role), env);
      return;
    }

    const richData = {
      files: [],
      is_album: false,
      is_text_only: false,
      is_rich: true,
      rich_blocks: parsedRich.blocks,
      rich_text: parsedRich.text,
      is_rtl: parsedRich.is_rtl
    };
    const richMessage = JSON.stringify(richData);
    const insertRes = await dbRun(
      env,
      "INSERT INTO drafts (user_id, media_type, message, caption, original_message_id, is_global, status) VALUES (?, ?, ?, ?, ?, ?, 'draft')",
      [chatId, "rich", richMessage, "", msg.message_id.toString(), isGlobal ? 1 : 0]
    );
    const richDraft = {
      id: insertRes.meta.last_row_id,
      caption: "",
      hashtags: "",
      message: richMessage,
      preview_message_id: null,
      original_message_id: msg.message_id.toString(),
      is_global: isGlobal ? 1 : 0
    };

    const created = await sendPreview(env, user, richDraft, isGlobal);
    if (created && user.hashtag_mode === "auto" && parsedRich.text) {
      ctx.waitUntil(autoGenerateTags(env, user, richDraft, isGlobal));
    }
    return;
  }

  const mediaType = getMediaType(msg);
  const draftCaption = processUserText(rawText, entities, user.caption_mode);

  // آلبوم فورواردشده: هر عضو آلبوم یک Update مستقل است.
  // اعضا را جداگانه در D1 نگه می‌داریم و همیشه بر اساس message_id مرتب می‌کنیم.
  if (msg.media_group_id) {
    if (!mediaType) return;
    const fileId = getFileId(msg, mediaType);
    if (!fileId) return;

    let group = await dbGet(env,
      "SELECT draft_id FROM draft_album_groups WHERE user_id = ? AND media_group_id = ?",
      [chatId, msg.media_group_id]);
    let draft = group
      ? await dbGet(env, "SELECT * FROM drafts WHERE id = ? AND user_id = ? AND status = 'draft'", [group.draft_id, chatId])
      : null;

    if (!draft) {
      const emptyData = JSON.stringify({ files: [], is_album: true, is_text_only: false });
      const insertRes = await dbRun(env,
        "INSERT INTO drafts (user_id, media_type, message, caption, original_message_id, media_group_id, is_global, status) VALUES (?, ?, ?, '', ?, ?, ?, 'draft')",
        [chatId, "album", emptyData, msg.message_id.toString(), msg.media_group_id, isGlobal ? 1 : 0]);
      const candidateId = insertRes.meta.last_row_id;
      await dbRun(env,
        "INSERT OR IGNORE INTO draft_album_groups(user_id, media_group_id, draft_id) VALUES (?, ?, ?)",
        [chatId, msg.media_group_id, candidateId]);
      group = await dbGet(env,
        "SELECT draft_id FROM draft_album_groups WHERE user_id = ? AND media_group_id = ?",
        [chatId, msg.media_group_id]);
      if (group.draft_id !== candidateId) {
        await dbRun(env, "DELETE FROM drafts WHERE id = ? AND status = 'draft'", [candidateId]);
      }
      draft = await dbGet(env, "SELECT * FROM drafts WHERE id = ? AND user_id = ? AND status = 'draft'", [group.draft_id, chatId]);
    }
    if (!draft) return;

    // سازگاری با آلبوم‌هایی که پیش از این اصلاحیه پیش‌نویس شده‌اند.
    const itemCount = await dbGet(env, "SELECT COUNT(*) AS count FROM draft_album_items WHERE draft_id = ?", [draft.id]);
    if (!itemCount || itemCount.count === 0) {
      const previous = parseDraftMessage(draft.message);
      const oldFiles = previous.files || [];
      for (let i = 0; i < oldFiles.length; i++) {
        await dbRun(env,
          "INSERT OR IGNORE INTO draft_album_items(draft_id, message_id, type, file_id) VALUES (?, ?, ?, ?)",
          [draft.id, i - oldFiles.length, oldFiles[i].type, oldFiles[i].file_id]);
      }
    }

    await dbRun(env,
      "INSERT OR IGNORE INTO draft_album_items(draft_id, message_id, type, file_id) VALUES (?, ?, ?, ?)",
      [draft.id, Number(msg.message_id), mediaType, fileId]);

    const hasCaption = rawText.trim().length > 0;
    const albumCaption = hasCaption ? processUserText(rawText, entities, user.caption_mode) : "";
    await dbRun(env,
      "UPDATE drafts SET caption = CASE WHEN ? <> '' THEN ? ELSE caption END, " +
      "original_message_id = CASE WHEN original_message_id IS NULL OR CAST(original_message_id AS INTEGER) > CAST(? AS INTEGER) THEN ? ELSE original_message_id END " +
      "WHERE id = ? AND status = 'draft'",
      [albumCaption, albumCaption, msg.message_id.toString(), msg.message_id.toString(), draft.id]);

    const albumItems = await dbAll(env,
      "SELECT type, file_id FROM draft_album_items WHERE draft_id = ? ORDER BY message_id ASC",
      [draft.id]);
    const currentData = parseDraftMessage(draft.message);
    const msgData = {
      ...currentData,
      files: albumItems,
      is_album: true,
      is_text_only: false
    };
    const updatedMsg = JSON.stringify(msgData);
    await dbRun(env, "UPDATE drafts SET message = ? WHERE id = ? AND status = 'draft'", [updatedMsg, draft.id]);

    // Durable Object serializes all members and debounces preview creation.
    // Late members safely update the same preview instead of racing another send.
    if (!env.ALBUM_COORDINATOR) throw new Error("ALBUM_COORDINATOR binding is not configured.");
    const coordinatorId = env.ALBUM_COORDINATOR.idFromName(chatId + ":" + msg.media_group_id);
    const coordinator = env.ALBUM_COORDINATOR.get(coordinatorId);
    const scheduled = await coordinator.fetch("https://album-coordinator/touch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: chatId, draftId: draft.id })
    });
    if (!scheduled.ok) throw new Error("Album coordinator rejected the update (HTTP " + scheduled.status + ").");
    return;
  }


  const richArticle = parseRichArticle(rawText);
  if (richArticle) {
    if (richArticle.error) {
      await sendMessage(chatId, "❌ " + richArticle.error, getMainKeyboard(user.role), env);
      return;
    }
    const richData = {
      files: [], is_album: false, is_text_only: false, is_rich: true,
      rich_html: richArticle.html, rich_media: richArticle.media || [], is_rtl: richArticle.is_rtl
    };
    const richMessage = JSON.stringify(richData);
    const insertRes = await dbRun(
      env,
      "INSERT INTO drafts (user_id, media_type, message, caption, original_message_id, is_global, status) VALUES (?, ?, ?, ?, ?, ?, 'draft')",
      [chatId, "rich", richMessage, "", msg.message_id.toString(), isGlobal ? 1 : 0]
    );
    const richDraft = {
      id: insertRes.meta.last_row_id, caption: "", hashtags: "", message: richMessage,
      preview_message_id: null, original_message_id: msg.message_id.toString(), is_global: isGlobal ? 1 : 0
    };
    await sendPreview(env, user, richDraft, isGlobal);
    return;
  }

  // پیام تکی
  const fileId = mediaType ? getFileId(msg, mediaType) : null;
  const files = fileId ? [{ type: mediaType, file_id: fileId }] : [];
  const isTextOnly = files.length === 0;
  const mediaTypeStr = mediaType || "text";
  const msgStr = JSON.stringify({ files: files, is_album: false, is_text_only: isTextOnly });

  const insertRes = await dbRun(env,
                                "INSERT INTO drafts (user_id, media_type, message, caption, original_message_id, is_global, status) VALUES (?, ?, ?, ?, ?, ?, 'draft')",
                                [chatId, mediaTypeStr, msgStr, draftCaption, msg.message_id.toString(), isGlobal ? 1 : 0]);

  const draftId = insertRes.meta.last_row_id;
  const newDraft = {
    id: draftId, caption: draftCaption, hashtags: "", message: msgStr,
    preview_message_id: null,
    original_message_id: msg.message_id.toString(),
    is_global: isGlobal ? 1 : 0
  };

  await sendPreview(env, user, newDraft, isGlobal);
  if (user.hashtag_mode === "auto" && newDraft.caption) {
    ctx.waitUntil(autoGenerateTags(env, user, newDraft, isGlobal));
  }
}

// ============================================================
//  Callback handler
// ============================================================
