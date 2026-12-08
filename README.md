# Telegram Channel Publisher

A multi-user Telegram publishing bot built on Cloudflare Workers and D1.

## Features
- Text, media and album publishing, previews, caption editing and draft cancellation
- Multi-channel publishing, per-user channels and owner-wide publishing
- AI hashtags, signatures, statistics and owner administration
- Telegram Rich Messages articles with `#article`, RTL/LTR and `tg://` media references
- Scheduled publishing with Cron Triggers, `/schedule` and `/unschedule`
- Telegram webhook secret-token verification when configured
- GitHub Actions CI and Wrangler deployment to the existing Worker

## Cloudflare Worker
The Worker name is hardcoded as `chanelpublisher`.

Before deployment, the workflow discovers the Cloudflare account that owns this Worker, then reads the existing `DB` D1 binding from that Worker’s settings. The D1 database name and ID are resolved from Cloudflare; identifiers are never guessed. Deployment stops if the Worker or its D1 binding cannot be identified uniquely.

The existing Workers AI binding named `AI` and other Worker configuration are preserved. Keep existing custom domains and routes configured in Cloudflare; this workflow does not modify Zone or route settings.

## GitHub Actions secrets
Add only these three repository secrets under Settings → Secrets and variables → Actions:

- `CLOUDFLARE_API_TOKEN`: Cloudflare API token
- `BOT_TOKEN`: Telegram bot token
- `OWNER_ID`: numeric Telegram owner ID

There is no longer a need to store `CLOUDFLARE_ACCOUNT_ID`, the Worker name, or the D1 database name/ID in GitHub.

### Cloudflare API token permissions
The token needs permission to read the account list, read Workers scripts and their settings, read D1 databases, and edit/deploy Workers scripts on the target account. If the current token lacks any required permission, discovery fails before deployment. A Global API Key is not required.

## Deployment flow
- Pull requests: TypeScript checks and tests only
- Push to `main`: checks, automatic Worker/D1 discovery, Wrangler validation and deployment
- After deployment, `BOT_TOKEN` and `OWNER_ID` are written to the same Worker and replaced using `wrangler secret put`.
- Other Worker secrets, including `SECRET_TOKEN`, are left untouched.
- Manual deployment: requires `deploy_production=true`
- Production deployments are serialized

After setting `SECRET_TOKEN`, register the Telegram webhook again with the same value so Telegram sends `X-Telegram-Bot-Api-Secret-Token`. Until set, the Worker accepts webhook requests for backward compatibility and logs a warning; authentication is not active.

## Local development
```bash
export CLOUDFLARE_API_TOKEN="your-api-token"
npm install
npm run check
npm run config:render
npm run dev
```

Use a local `.dev.vars` file for Worker secrets; never commit it.

## Rich articles
Send an HTML message beginning with `#article`. Use `#rtl` or `#ltr` immediately after `#article` to override direction detection. Previously uploaded Telegram media can be referenced with `tg://photo?id=...`, `tg://video?id=...`, `tg://audio?id=...` or `tg://document?id=...`.

## Scheduled publishing
Reply to a draft preview with an ISO 8601 datetime that includes a timezone:
```text
/schedule 2026-12-09T18:30:00+03:30
```
Reply with `/unschedule` to return the draft to normal state. Times are stored in UTC and Cron checks due drafts every minute.

## Data preservation
The runtime migration creates a migration ledger and an index on `drafts(status, scheduled_at)`. Existing tables and rows are not dropped or rebuilt. Legacy column checks remain in place.

## License
MIT
