// @ts-nocheck
import { escapeAndLinkify, escapeHtml } from "../utils/text.ts";

export function parseDraftMessage(msgStr) {
  if (!msgStr) return { files: [], is_album: false, is_text_only: true };
  try {
    if (msgStr.startsWith("{")) return JSON.parse(msgStr);
  } catch (e) { }
  return { files: [{ type: "photo", file_id: msgStr }], is_album: false, is_text_only: false };
}

// ============================================================
//  Hashtag generation
// ============================================================

export function cleanTextForHashtags(text) {
  if (!text) return "";
  text = text.replace(/https?:\/\/[^\s]+/gi, "");
  text = text.replace(/(^|\s)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\/[^\s]*/g, "$1");
  text = text.replace(/@[\w\u0600-\u06FF]+/g, "");
  text = text.replace(/#[\w\u0600-\u06FF]+/g, "");
  text = text.replace(/^\s*[\r\n]/gm, "");
  return text.trim();
}

export async function generateHashtags(text, env) {
  try {
    if (!env.AI) return "";
    const prompt =
    `Generate exactly 10 relevant hashtags in English for the given text. ` +
    `Output only hashtags separated by spaces in a single line. Each hashtag must start with '#'. ` +
    `No other text.\n\nText: "${text}"\nHashtags:`;
    const res = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fp8-fast", {
      prompt: prompt, temperature: 0.1, max_tokens: 200
    });
    let aiText = "";
    if (res) {
      if (typeof res.response === "string") aiText = res.response;
      else if (typeof res.result === "string") aiText = res.result;
      else if (res.response && typeof res.response === "object" && res.response.text)
        aiText = res.response.text;
    }
    if (aiText) {
      const words = aiText.match(/#[a-zA-Z0-9_]+/g);
      if (words && words.length > 0) {
        const unique = [...new Set(words)].slice(0, 10);
        return unique.join(" ");
      }
    }
  } catch (e) {
    console.error("AI error", e);
  }
  return "";
}

// ============================================================
//  Compose final caption (HTML)
// ============================================================

export function composeCaption(caption, hashtags, signature, signatureEnabled, hasExistingContent = false) {
  const parts = [];
  if (caption && caption.trim()) parts.push(caption);
  if (hashtags && hashtags.trim()) parts.push(escapeHtml(hashtags));

  // امضا فقط زیر محتوای واقعی پست قرار می‌گیرد؛ هیچ‌وقت به‌تنهایی کپشن نمی‌شود.
  if (((caption && caption.trim()) || hasExistingContent) && signatureEnabled && signature && signature.trim()) {
    const signatureHtml = signature.startsWith("__MHD_SIGNATURE_HTML_V1__\n")
      ? signature.slice("__MHD_SIGNATURE_HTML_V1__\n".length)
      : escapeAndLinkify(signature); // سازگاری با امضاهای ذخیره‌شده در نسخه‌های قبلی.
    parts.push(signatureHtml);
  }
  return parts.join("\n\n");
}

// ============================================================
//  Keyboards
// ============================================================

export function getMainKeyboard(role) {
  const keyboard = [
    [{ text: "➕ پست جدید" }, { text: "📡 کانال‌های من" }],
    [{ text: "➕ افزودن کانال" }, { text: "🗑 حذف کانال" }],
    [{ text: "✍️ امضا" }, { text: "📊 آمار" }, { text: "⚙️ تنظیمات" }]
  ];
  if (role === "owner") {
    keyboard.push([{ text: "👑 کاربران" }, { text: "📈 آمار کل" }]);
    keyboard.push([{ text: "🚫 مسدود کردن" }, { text: "📢 همگانی" }]);
    keyboard.push([{ text: "🌍 پست سراسری" }]);
  }
  return { keyboard: keyboard, resize_keyboard: true };
}

export function getPreviewKeyboard(hasHashtags, isGlobal, draftId) {
  const buttons = [];
  if (isGlobal) {
    buttons.push([
      { text: "🚀 انتشار سراسری", callback_data: `gpub_${draftId}` },
      { text: "✏️ ویرایش کپشن", callback_data: `gedit_${draftId}` }
    ]);
    buttons.push([
      { text: "✨ تولید هشتگ", callback_data: `ggen_${draftId}` },
      { text: "❌ لغو", callback_data: `gcancel_${draftId}` }
    ]);
  } else {
    buttons.push([
      { text: "🚀 انتشار", callback_data: `pub_${draftId}` },
      { text: "✏️ ویرایش کپشن", callback_data: `edit_${draftId}` }
    ]);
    if (hasHashtags) {
      buttons.push([
        { text: "🔄 تولید مجدد", callback_data: `regen_${draftId}` },
        { text: "❌ حذف", callback_data: `rem_${draftId}` }
      ]);
    } else {
      buttons.push([{ text: "✨ تولید هشتگ", callback_data: `gen_${draftId}` }]);
    }
    buttons.push([{ text: "❌ لغو", callback_data: `cancel_${draftId}` }]);
  }
  return { inline_keyboard: buttons };
}

// ============================================================
//  Smart publish (split HTML-safe)
// ============================================================
