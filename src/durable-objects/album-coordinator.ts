import type { Env } from "../types.ts";
import { dbGet, getUser } from "../repositories/database.ts";
import { autoGenerateTags, editPreviewMessage, sendPreview } from "../services/publishing.ts";
import { parseDraftMessage } from "../services/content.ts";

const ALBUM_QUIET_PERIOD_MS = 1800;

interface AlbumJob {
  userId: string;
  draftId: number;
  touchedAt: number;
}

export class AlbumCoordinator {
  private state: DurableObjectState;
  private env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

    let payload: any;
    try {
      payload = await request.json();
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    if (typeof payload?.userId !== "string" || !payload.userId ||
        !Number.isInteger(Number(payload.draftId)) || Number(payload.draftId) <= 0) {
      return new Response("Invalid album job", { status: 400 });
    }

    const job: AlbumJob = {
      userId: payload.userId,
      draftId: Number(payload.draftId),
      touchedAt: Date.now()
    };

    await this.state.storage.put("job", job);
    await this.state.storage.setAlarm(job.touchedAt + ALBUM_QUIET_PERIOD_MS);
    return Response.json({ ok: true, scheduled: true });
  }

  async alarm(): Promise<void> {
    const job = await this.state.storage.get<AlbumJob>("job");
    if (!job) return;

    const remaining = job.touchedAt + ALBUM_QUIET_PERIOD_MS - Date.now();
    if (remaining > 0) {
      await this.state.storage.setAlarm(Date.now() + remaining);
      return;
    }

    const draft = await dbGet(
      this.env,
      "SELECT * FROM drafts WHERE id = ? AND user_id = ? AND status = 'draft'",
      [job.draftId, job.userId]
    );
    if (!draft) {
      await this.state.storage.deleteAll();
      return;
    }

    const user = await getUser(this.env, job.userId);
    if (!user || user.is_banned) {
      await this.state.storage.deleteAll();
      return;
    }

    const isGlobal = draft.is_global === 1 || draft.is_global === true;
    const result = draft.preview_message_id
      ? await editPreviewMessage(this.env, user, draft, isGlobal)
      : await sendPreview(this.env, user, draft, isGlobal);

    if (result === false || result?.ok === false) {
      throw new Error("Album preview could not be created or updated.");
    }

    const freshDraft = await dbGet(
      this.env,
      "SELECT * FROM drafts WHERE id = ? AND user_id = ? AND status = 'draft'",
      [job.draftId, job.userId]
    );
    if (freshDraft && user.hashtag_mode === "auto") {
      const messageData = parseDraftMessage(freshDraft.message);
      if (freshDraft.caption || messageData.rich_text) {
        await autoGenerateTags(this.env, user, freshDraft, isGlobal);
      }
    }

    await this.state.storage.deleteAll();
  }
}
