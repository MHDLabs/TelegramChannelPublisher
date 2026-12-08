// @ts-nocheck
let DB_READY = false;

export async function dbRun(env, sql, params = []) {
  let stmt = env.DB.prepare(sql);
  if (params && params.length > 0) stmt = stmt.bind(...params);
  return stmt.run();
}

export async function dbAll(env, sql, params = []) {
  let stmt = env.DB.prepare(sql);
  if (params && params.length > 0) stmt = stmt.bind(...params);
  const res = await stmt.all();
  return (res && res.results) || [];
}

export async function dbGet(env, sql, params = []) {
  try {
    let stmt = env.DB.prepare(sql);
    if (params && params.length > 0) stmt = stmt.bind(...params);
    return await stmt.first();
  } catch (e) {
    console.error("dbGet error", e);
    return null;
  }
}

export async function ensureDb(env) {
  if (DB_READY) return;
  try {
    const check = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='users'"
    ).first();

    if (!check) {
      await env.DB.batch([
        env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS users (" +
          "id TEXT PRIMARY KEY, role TEXT DEFAULT 'user', state TEXT DEFAULT 'idle', " +
          "signature TEXT DEFAULT '', signature_enabled INTEGER DEFAULT 0, " +
          "is_banned INTEGER DEFAULT 0, caption_mode TEXT DEFAULT 'auto', " +
          "hashtag_mode TEXT DEFAULT 'manual', pending_draft_id INTEGER, " +
          "state_updated_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)"
        ),
        env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS channels (" +
          "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, chat_id TEXT, " +
          "title TEXT, username TEXT, is_default INTEGER DEFAULT 0, " +
          "is_active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)"
        ),
        env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_channels_user ON channels(user_id)"),
                         env.DB.prepare(
                           "CREATE TABLE IF NOT EXISTS drafts (" +
                           "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, media_type TEXT, " +
                           "message TEXT DEFAULT '', caption TEXT DEFAULT '', hashtags TEXT DEFAULT '', " +
                           "status TEXT DEFAULT 'draft', scheduled_at TEXT, published_at TEXT, " +
                           "deleted_at TEXT, original_message_id TEXT, preview_message_id TEXT, " +
                           "media_group_id TEXT, is_global INTEGER DEFAULT 0, " +
                           "created_at TEXT DEFAULT CURRENT_TIMESTAMP)"
                         ),
                         env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_drafts_user ON drafts(user_id)"),
                         env.DB.prepare(
                           "CREATE TABLE IF NOT EXISTS posts (" +
                           "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, channel_id INTEGER, " +
                           "draft_id INTEGER, telegram_message_id TEXT, status TEXT DEFAULT 'success', " +
                           "created_at TEXT DEFAULT CURRENT_TIMESTAMP)"
                         ),
                         env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id)")
      ]);
    }

    const userCols = await dbAll(env, "PRAGMA table_info(users)");
    const userColNames = userCols.map(c => c.name);
    if (!userColNames.includes("caption_mode"))
      await dbRun(env, "ALTER TABLE users ADD COLUMN caption_mode TEXT DEFAULT 'auto'");
    if (!userColNames.includes("hashtag_mode"))
      await dbRun(env, "ALTER TABLE users ADD COLUMN hashtag_mode TEXT DEFAULT 'manual'");
    if (!userColNames.includes("pending_draft_id"))
      await dbRun(env, "ALTER TABLE users ADD COLUMN pending_draft_id INTEGER");
    if (!userColNames.includes("state_updated_at"))
      await dbRun(env, "ALTER TABLE users ADD COLUMN state_updated_at TEXT");

    const draftCols = await dbAll(env, "PRAGMA table_info(drafts)");
    const draftColNames = draftCols.map(c => c.name);
    if (!draftColNames.includes("original_message_id"))
      await dbRun(env, "ALTER TABLE drafts ADD COLUMN original_message_id TEXT");
    if (!draftColNames.includes("preview_message_id"))
      await dbRun(env, "ALTER TABLE drafts ADD COLUMN preview_message_id TEXT");
    if (!draftColNames.includes("media_group_id"))
      await dbRun(env, "ALTER TABLE drafts ADD COLUMN media_group_id TEXT");
    if (!draftColNames.includes("is_global"))
      await dbRun(env, "ALTER TABLE drafts ADD COLUMN is_global INTEGER DEFAULT 0");

    await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_drafts_orig_msg ON drafts(original_message_id)");
    await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_drafts_prev_msg ON drafts(preview_message_id)");
    await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_drafts_media_group ON drafts(media_group_id)");
    await dbRun(env, "CREATE TABLE IF NOT EXISTS draft_album_groups (user_id TEXT NOT NULL, media_group_id TEXT NOT NULL, draft_id INTEGER NOT NULL, preview_claimed INTEGER DEFAULT 0, PRIMARY KEY(user_id, media_group_id), UNIQUE(draft_id))");
    const albumGroupCols = await dbAll(env, "PRAGMA table_info(draft_album_groups)");
    if (!albumGroupCols.some(col => col.name === "preview_claimed"))
      await dbRun(env, "ALTER TABLE draft_album_groups ADD COLUMN preview_claimed INTEGER DEFAULT 0");
    await dbRun(env, "CREATE TABLE IF NOT EXISTS draft_album_items (draft_id INTEGER NOT NULL, message_id INTEGER NOT NULL, type TEXT NOT NULL, file_id TEXT NOT NULL, PRIMARY KEY(draft_id, message_id))");
    await dbRun(env, "INSERT OR IGNORE INTO draft_album_groups(user_id, media_group_id, draft_id) SELECT user_id, media_group_id, MIN(id) FROM drafts WHERE media_group_id IS NOT NULL AND status = 'draft' GROUP BY user_id, media_group_id");
    await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_draft_album_items_order ON draft_album_items(draft_id, message_id)");
    await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status)");
    await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_channels_chat ON channels(chat_id)");
    await dbRun(env, "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP)");
    const scheduledMigration = await dbGet(env, "SELECT name FROM schema_migrations WHERE name = ?", ["0001_scheduled_publishing"]);
    if (!scheduledMigration) {
      await dbRun(env, "CREATE INDEX IF NOT EXISTS idx_drafts_scheduled_status ON drafts(status, scheduled_at)");
      await dbRun(env, "INSERT OR IGNORE INTO schema_migrations(name) VALUES (?)", ["0001_scheduled_publishing"]);
    }

    DB_READY = true;
  } catch (e) {
    console.error("DB init error", e);
    throw new Error("Database initialization failed");
  }
}

export async function getUser(env, id) {
  return await dbGet(env, "SELECT * FROM users WHERE id = ?", [id]);
}

export async function createUser(env, id, role) {
  await dbRun(env, "INSERT OR IGNORE INTO users (id, role) VALUES (?, ?)", [id, role]);
}

export async function updateUserState(env, id, state) {
  await dbRun(env,
              "UPDATE users SET state = ?, state_updated_at = CURRENT_TIMESTAMP WHERE id = ?",
              [state, id]);
}

// ============================================================
//  Draft parsing
// ============================================================
