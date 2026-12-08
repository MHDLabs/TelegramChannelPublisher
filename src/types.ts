export interface Env {
  BOT_TOKEN: string;
  OWNER_ID?: string;
  SECRET_TOKEN?: string;
  DB: D1Database;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<any> };
}
