import "dotenv/config";
import { execSync } from "node:child_process";

const targetUrl = process.env.TARGET_MIGRATION_URL || process.env.MIGRATION_DATABASE_URL;
if (!targetUrl) {
  console.error("ERROR: MIGRATION_DATABASE_URL is missing in apps/api/.env");
  process.exit(1);
}

execSync("npx prisma migrate deploy", {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: targetUrl,
  },
});