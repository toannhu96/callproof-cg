/**
 * Call every CoinGecko endpoint the app uses, once, with your own key, and save
 * the responses as fixtures. Run this first on a new key: it shows at once
 * whether the plan includes each endpoint.
 *
 *   COINGECKO_API_KEY=... pnpm probe
 *
 * Writes fixtures/<date>/<name>.json and prints one PASS or FAIL line per call.
 * The key is sent only to CoinGecko and never written to disk.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCoinGeckoClient, ProviderError, type ApiReceipt } from "../src";

const apiKey = process.env.COINGECKO_API_KEY;
if (!apiKey) {
  console.error("Set COINGECKO_API_KEY first. Nothing was called.");
  process.exit(1);
}

/** Bonk: a long-lived Solana token, listed on CoinGecko and traded in many pools. */
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const CANDLES = 30;
const now = Date.now();
const weekAgo = new Date(now - 7 * DAY_MS);

const receipts: ApiReceipt[] = [];
const client = createCoinGeckoClient({ apiKey, onReceipt: (r) => void receipts.push(r) });
const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures", new Date(now).toISOString().slice(0, 10));
await mkdir(outDir, { recursive: true });

let failed = 0;
async function probe<T>(name: string, call: () => Promise<{ data: T }>, describe: (data: T) => string) {
  try {
    const { data } = await call();
    await writeFile(resolve(outDir, `${name}.json`), JSON.stringify(data, null, 1));
    console.log(`PASS  ${name}  ${describe(data)}`);
  } catch (error) {
    failed++;
    const detail = error instanceof ProviderError ? `[${error.kind}] ${error.message}` : String(error);
    console.log(`FAIL  ${name}  ${detail}`);
  }
}

await probe("key", () => client.key(), (d) => `plan: ${d.plan ?? "unknown"}`);
await probe("search-btc", () => client.search("BTC"), (d) => `${d.coins.length} coins`);
await probe("coin-bonk", () => client.coin("bonk"), (d) => `solana mint: ${d.platforms?.solana ?? "none"}`);
await probe(
  "market-chart-range-btc-past-day",
  () => client.marketChartRange("bitcoin", new Date(weekAgo.getTime() - DAY_MS), weekAgo),
  (d) => `${d.prices.length} points, ${d.prices.length > 1 ? Math.round((d.prices[1]![0] - d.prices[0]![0]) / MINUTE_MS) : "?"} min apart`,
);
await probe("simple-price", () => client.simplePrice(["bitcoin", "solana"]), (d) => `BTC $${d.bitcoin?.usd}`);
await probe("onchain-token", () => client.onchainToken(MINT), (d) => `symbol: ${d.data.attributes.symbol}`);
await probe("onchain-token-info", () => client.onchainTokenInfo(MINT), (d) => `mint authority: ${String(d.data.attributes.mint_authority)}`);
await probe("onchain-token-ohlcv-minute-week-ago", () => client.onchainTokenOhlcv(MINT, weekAgo, CANDLES), (d) => `${d.data.attributes.ohlcv_list.length} one-minute candles`);
await probe("onchain-simple-price", () => client.onchainSimplePrice([MINT]), (d) => `$${d.data.attributes.token_prices[MINT]}`);

await writeFile(resolve(outDir, "_receipts.json"), JSON.stringify(receipts, null, 1));
console.log(failed ? `\n${failed} call(s) failed. A [plan] failure means this key's plan does not include that endpoint.` : `\nAll calls passed. Fixtures saved to ${outDir}`);
process.exit(failed ? 1 : 0);
