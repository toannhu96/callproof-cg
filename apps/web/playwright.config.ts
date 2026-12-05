import { defineConfig } from "@playwright/test";

const WEB = 3200;
const FAKE = 4319;

/**
 * End-to-end: the real web app (production build) against stand-ins for CoinGecko,
 * X, the Anthropic API and a Solana RPC node, on a fresh throwaway database. Run with `pnpm e2e`.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${WEB}`, trace: "off" },
  webServer: [
    { command: `node e2e/fake-apis.mjs`, port: FAKE, env: { FAKE_API_PORT: String(FAKE) }, reuseExistingServer: false },
    {
      command: `rm -rf .e2e-db && next start -p ${WEB}`,
      port: WEB,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PGLITE_DIR: ".e2e-db",
        CRON_SECRET: "e2e-secret",
        COINGECKO_API_KEY: "e2e-fake-key",
        COINGECKO_API_BASE: `http://localhost:${FAKE}/cg`,
        X_SYNDICATION_BASE: `http://localhost:${FAKE}/x`,
        X_OEMBED_BASE: `http://localhost:${FAKE}/x`,
        ANTHROPIC_API_KEY: "e2e-fake-key",
        ANTHROPIC_API_BASE: `http://localhost:${FAKE}/llm`,
        SOLANA_CLUSTER: "devnet",
        SOLANA_RPC_URL: `http://localhost:${FAKE}/rpc`,
        TR_ALLOW_CLOCK_OVERRIDE: "1",
        TR_CHECKS_PER_MINUTE: "100",
        NEXT_PUBLIC_SITE_URL: `http://localhost:${WEB}`,
      },
    },
  ],
});
