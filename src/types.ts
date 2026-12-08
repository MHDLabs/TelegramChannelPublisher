export interface Env {
  BOT_TOKEN: string;
  OWNER_ID?: string;
  SECRET_TOKEN?: string;
  DB: D1Database;
  ALBUM_COORDINATOR: DurableObjectNamespace;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<any> };
}
