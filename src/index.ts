import type { Env } from "./types.ts";
import { ensureDb } from "./repositories/database.ts";
import { handleMessage } from "./handlers/message.ts";
import { handleCallback } from "./handlers/callback.ts";
import { runScheduledPublications } from "./services/scheduler.ts";

function constantTimeEqual(actual: string, expected: string): boolean {
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < actual.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

const worker: ExportedHandler<Env> = {
  async fetch(request, env, ctx) {
    if (request.method === "GET") {
      const url = new URL(request.url);
      if (url.pathname === "/" || url.pathname === "/health") {
        return Response.json({ ok: true, service: "Telegram Channel Publisher", version: "3.0.0" });
      }
      return new Response("Not Found", { status: 404 });
    }
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    if (!env.BOT_TOKEN || !env.DB) return new Response("Service configuration error", { status: 503 });

    if (env.SECRET_TOKEN) {
      const supplied = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (!constantTimeEqual(supplied, env.SECRET_TOKEN)) return new Response("Unauthorized", { status: 401 });
    } else {
      console.warn("Webhook authentication is disabled: configure SECRET_TOKEN and re-register the Telegram webhook.");
    }

    let update: any;
    try {
      update = await request.json();
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
    if (!update || typeof update !== "object") return new Response("OK", { status: 200 });

    try {
      await ensureDb(env);
      if (update.message) await handleMessage(update, env, ctx);
      else if (update.callback_query) await handleCallback(update, env);
    } catch (error) {
      console.error("Unhandled webhook error", error);
      return new Response("Internal Server Error", { status: 500 });
    }
    return new Response("OK", { status: 200 });
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledPublications(env));
  }
};
export default worker;


export { AlbumCoordinator } from "./durable-objects/album-coordinator.ts";
