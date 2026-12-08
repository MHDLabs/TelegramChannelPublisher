export const STATES = {
  IDLE: "idle",
  WAITING_CHANNEL_FORWARD: "waiting_channel_forward",
  WAITING_DELETE_CHANNEL: "waiting_delete_channel",
  WAITING_SIGNATURE: "waiting_signature",
  WAITING_BAN_USER: "waiting_ban_user",
  WAITING_BROADCAST: "waiting_broadcast",
  WAITING_GLOBAL_POST: "waiting_global_post",
  WAITING_CAPTION_EDIT: "waiting_caption_edit"
};
export const MAX_CAPTION_LEN = 1024;
export const MAX_TEXT_LEN = 4096;
export const STATE_TTL_MS = 10 * 60 * 1000;
