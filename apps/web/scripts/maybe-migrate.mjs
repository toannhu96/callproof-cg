// Runs before `next build`. With DATABASE_URL set (a Vercel deploy), bring the
// database schema up to date first; migrations are idempotent. Without it (local
// builds, CI, the end-to-end suite) there is nothing to migrate.
import { spawnSync } from "node:child_process";

if (!process.env.DATABASE_URL) process.exit(0);
console.log("DATABASE_URL is set: applying database migrations before the build.");
const r = spawnSync("pnpm", ["--filter", "@tr/db", "migrate"], { stdio: "inherit" });
process.exit(r.status ?? 1);
