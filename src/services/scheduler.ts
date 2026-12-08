import { dbAll, dbGet, dbRun, ensureDb, getUser } from "../repositories/database.ts";
import { publishDraft } from "./publishing.ts";

export async function runScheduledPublications(env) {
  await ensureDb(env);
  const dueDrafts = await dbAll(env, "SELECT id, user_id FROM drafts WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND julianday(scheduled_at) <= julianday('now') ORDER BY scheduled_at LIMIT 20", []);
  for (const due of dueDrafts) {
    try {
      const claim = await dbRun(env, "UPDATE drafts SET status = 'publishing' WHERE id = ? AND status = 'scheduled'", [due.id]);
      if (!claim.meta || claim.meta.changes !== 1) continue;
      const user = await getUser(env, due.user_id);
      const draft = await dbGet(env, "SELECT * FROM drafts WHERE id = ?", [due.id]);
      if (!user || !draft || user.is_banned) {
        await dbRun(env, "UPDATE drafts SET status = 'failed' WHERE id = ? AND status = 'publishing'", [due.id]);
        continue;
      }
      draft.is_global = draft.is_global === 1;
      await publishDraft(env, user, draft);
    } catch (error) {
      console.error("Scheduled publication failed", due.id, error);
      await dbRun(env, "UPDATE drafts SET status = 'failed' WHERE id = ? AND status = 'publishing'", [due.id]);
    }
  }
}
