# Telegram Channel Publisher

Cloudflare Workers + D1 Telegram publishing bot.

## Features
- Text and media publishing, albums, previews, caption edits and draft cancellation
- Multi-channel publishing, per-user channels and owner-wide publishing
- AI hashtags, signatures, statistics and owner administration
- Telegram Rich Messages articles with \`#article\`, RTL/LTR and \`tg://\` media references
- Scheduled publishing with Cron Triggers, \`/schedule\` and \`/unschedule\`
- Telegram webhook secret-token verification when configured
- GitHub Actions CI and deployment to an explicitly configured existing Worker

## Layout
\`\`\`text
src/
├── handlers/
├── repositories/
├── services/
├── telegram/
├── utils/
├── constants.ts
├── types.ts
└── index.ts
migrations/
scripts/
tests/
.github/workflows/
\`\`\`

## Existing Cloudflare resources
Keep these configured on the existing Worker: \`BOT_TOKEN\`, \`SECRET_TOKEN\`, \`OWNER_ID\`, D1 binding \`DB\`, Workers AI binding \`AI\`.

After setting \`SECRET_TOKEN\`, register the Telegram webhook again with the same value so Telegram sends \`X-Telegram-Bot-Api-Secret-Token\`. Until set, the Worker accepts webhook requests for backward compatibility and logs a warning; authentication is not active.

## GitHub Actions
Repository **Secrets**:
- \`CLOUDFLARE_API_TOKEN\`: External CI/CD token scoped to this Worker only
- \`CLOUDFLARE_ACCOUNT_ID\`: Cloudflare account ID

Repository **Secrets**:
- \`CLOUDFLARE_WORKER_NAME\`: exact existing Worker name
- \`CLOUDFLARE_D1_DATABASE_NAME\`: exact existing D1 database name
- \`CLOUDFLARE_D1_DATABASE_ID\`: exact existing D1 database ID

Do not guess these values. The workflow fails before deployment if any target identifier or credential is missing. Keep existing domain/route associations configured in Cloudflare; this workflow updates Worker code and bindings, not zone routing rules.

All Cloudflare deployment credentials and target identifiers remain in GitHub Secrets. D1's additive runtime migration uses the existing DB binding, so the CI token does not need direct D1 permissions.

- Pull requests: checks only
- Push to \`main\`: deploy after successful checks
- Manual deploy: requires \`deploy_production=true\`
- Production deploys are serialized

## Local development
\`\`\`bash
export CLOUDFLARE_WORKER_NAME="your-existing-worker"
export CLOUDFLARE_D1_DATABASE_NAME="your-existing-database"
export CLOUDFLARE_D1_DATABASE_ID="your-d1-id"
npm install
npm run check
npm run dev
\`\`\`
Use a local \`.dev.vars\` file for Worker secrets; never commit it.

## Rich articles
Send an HTML message beginning with \`#article\`. Use \`#rtl\` or \`#ltr\` immediately after \`#article\` to override direction detection. Previously uploaded Telegram media can be referenced with \`tg://photo?id=...\`, \`tg://video?id=...\`, \`tg://audio?id=...\` or \`tg://document?id=...\`.

## Scheduled publishing
Reply to a draft preview with an ISO 8601 datetime that includes a timezone:
\`\`\`text
/schedule 2026-12-09T18:30:00+03:30
\`\`\`
Reply with \`/unschedule\` to return the draft to normal state. Times are stored in UTC and Cron checks due drafts every minute.

## Data preservation
The runtime migration creates a migration ledger and an index on \`drafts(status, scheduled_at)\`. Existing tables and rows are not dropped or rebuilt. Legacy column checks remain in place.

## License
MIT
