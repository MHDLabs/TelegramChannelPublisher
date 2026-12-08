import fs from "node:fs";
import path from "node:path";
const required = ["CLOUDFLARE_WORKER_NAME", "CLOUDFLARE_D1_DATABASE_NAME", "CLOUDFLARE_D1_DATABASE_ID"];
for (const name of required) {
  if (!process.env[name]?.trim()) throw new Error(`Missing GitHub Actions repository variable: ${name}`);
}
const config = JSON.parse(fs.readFileSync(path.resolve("wrangler.jsonc"), "utf8"));
config.name = process.env.CLOUDFLARE_WORKER_NAME.trim();
config.d1_databases[0].database_name = process.env.CLOUDFLARE_D1_DATABASE_NAME.trim();
config.d1_databases[0].database_id = process.env.CLOUDFLARE_D1_DATABASE_ID.trim();
const outputDirectory = path.resolve(".wrangler");
fs.mkdirSync(outputDirectory, { recursive: true });
const outputPath = path.join(outputDirectory, "generated.jsonc");
fs.writeFileSync(outputPath, JSON.stringify(config, null, 2) + "\n");
console.log(`Rendered Wrangler config for Worker: ${config.name}`);
