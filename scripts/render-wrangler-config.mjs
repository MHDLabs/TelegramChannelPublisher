import fs from "node:fs";
import path from "node:path";

const API_BASE = "https://api.cloudflare.com/client/v4";
const WORKER_NAME = "chanelpublisher";
const DB_BINDING = "DB";
const token = process.env.CLOUDFLARE_API_TOKEN?.trim();

if (!token) {
  throw new Error("Missing GitHub Actions secret: CLOUDFLARE_API_TOKEN");
}

async function cloudflare(pathname) {
  const response = await fetch(`${API_BASE}${pathname}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare API returned an invalid response (HTTP ${response.status})`);
  }

  if (!response.ok || payload.success !== true) {
    const messages = (payload.errors ?? []).map((item) => item.message).filter(Boolean);
    throw new Error(
      `Cloudflare API request failed (HTTP ${response.status}): ${messages.join("; ") || "unknown error"}`
    );
  }

  return payload.result;
}

const accounts = await cloudflare("/accounts?per_page=50");
if (!Array.isArray(accounts) || accounts.length === 0) {
  throw new Error("No Cloudflare account is visible to CLOUDFLARE_API_TOKEN.");
}

// Locate the account that already owns the target Worker. This avoids deploying
// to an arbitrary account when the token can access more than one account.
const workerMatches = [];
for (const account of accounts) {
  const scripts = await cloudflare(
    `/accounts/${encodeURIComponent(account.id)}/workers/scripts?per_page=100`
  );
  if (Array.isArray(scripts) && scripts.some((script) => script.id === WORKER_NAME)) {
    workerMatches.push(account);
  }
}

if (workerMatches.length !== 1) {
  throw new Error(
    workerMatches.length === 0
      ? `Could not find the existing Worker "${WORKER_NAME}" in accessible Cloudflare accounts. No deployment was attempted.`
      : `Found "${WORKER_NAME}" in multiple Cloudflare accounts. Refusing an ambiguous deployment.`
  );
}

const account = workerMatches[0];
const accountId = account.id;
const settings = await cloudflare(
  `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(WORKER_NAME)}/settings`
);
const bindings = settings?.bindings ?? [];
const databaseBindings = bindings.filter(
  (binding) => binding.type === "d1" && binding.name === DB_BINDING
);

if (databaseBindings.length !== 1 || !databaseBindings[0].id) {
  throw new Error(
    `The existing Worker must have exactly one D1 binding named "${DB_BINDING}". Refusing to guess a database.`
  );
}

const databaseId = databaseBindings[0].id;
const database = await cloudflare(
  `/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}`
);

if (!database?.name || database.uuid !== databaseId) {
  throw new Error("Could not verify the D1 database currently bound to the existing Worker.");
}

const config = JSON.parse(fs.readFileSync(path.resolve("wrangler.jsonc"), "utf8"));
config.name = WORKER_NAME;
config.account_id = accountId;
const d1 = (config.d1_databases ?? []).find((binding) => binding.binding === DB_BINDING);
if (!d1) {
  throw new Error(`Wrangler template is missing the "${DB_BINDING}" D1 binding.`);
}
d1.database_name = database.name;
d1.database_id = databaseId;

const outputPath = path.resolve("wrangler.generated.jsonc");
fs.writeFileSync(outputPath, JSON.stringify(config, null, 2) + "\n");

// GitHub Actions makes the discovered account ID available to subsequent steps.
if (process.env.GITHUB_ENV) {
  fs.appendFileSync(process.env.GITHUB_ENV, `CLOUDFLARE_ACCOUNT_ID=${accountId}\n`);
}

console.log(`Resolved existing Worker: ${WORKER_NAME}`);
console.log(`Resolved existing D1 binding: ${DB_BINDING} -> ${database.name}`);
console.log("Cloudflare account and database were discovered from the existing Worker configuration.");
