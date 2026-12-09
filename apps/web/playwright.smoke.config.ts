import { defineConfig } from "@playwright/test";

/**
 * Smoke test against a deployed site. Stores nothing: every request is a read
 * or one the server must refuse. Run with `SMOKE_URL=https://<site> pnpm smoke`.
 */
const SMOKE_URL = process.env.SMOKE_URL;
if (!SMOKE_URL) throw new Error("Set SMOKE_URL to the deployed site, e.g. SMOKE_URL=https://example.vercel.app");

export default defineConfig({
  testDir: "./e2e-smoke",
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [["list"]],
  use: { baseURL: SMOKE_URL.replace(/\/$/, ""), trace: "off" },
});
