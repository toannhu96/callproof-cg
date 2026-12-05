import { coinSource, mintOf, type PriceProvider } from "../provider";
import type { PricePoint } from "../types";
import { OHLCV_MAX_LIMIT, type CoinGeckoClient } from "./client";

const MINUTE_MS = 60_000;
/** Most ids or addresses sent in one latest-price call. */
const LATEST_BATCH = 50;

function validPoint(ts: number, price: number | null | undefined): PricePoint[] {
  return typeof price === "number" && price > 0 && Number.isFinite(ts) ? [{ ts, priceUsd: price }] : [];
}

/**
 * Prices from CoinGecko: listed coins from their market chart, Solana tokens
 * from the one-minute candles of their most liquid pool.
 */
export function createCoinGeckoPrices(client: CoinGeckoClient): PriceProvider {
  async function onchainHistory(mint: string, from: Date, to: Date): Promise<PricePoint[]> {
    const minutes = Math.ceil((to.getTime() - from.getTime()) / MINUTE_MS) + 1;
    const res = await client.onchainTokenOhlcv(mint, to, Math.min(minutes, OHLCV_MAX_LIMIT));
    // A candle's open is the price at the candle's own timestamp.
    return res.data.data.attributes.ohlcv_list
      .flatMap(([seconds, open]) => validPoint(seconds * 1000, open))
      .filter((p) => p.ts >= from.getTime() && p.ts <= to.getTime())
      .sort((a, b) => a.ts - b.ts);
  }

  async function listedHistory(id: string, from: Date, to: Date): Promise<PricePoint[]> {
    const res = await client.marketChartRange(id, from, to);
    return res.data.prices.flatMap(([ts, price]) => validPoint(ts, price)).sort((a, b) => a.ts - b.ts);
  }

  return {
    historical(coinId, from, to) {
      const mint = mintOf(coinId);
      return mint ? onchainHistory(mint, from, to) : listedHistory(coinId, from, to);
    },

    async latest(coinIds) {
      const out = new Map<string, number>();
      const unique = [...new Set(coinIds)];
      const listed = unique.filter((id) => coinSource(id) === "coingecko");
      const onchain = unique.filter((id) => coinSource(id) === "onchain");

      for (let i = 0; i < listed.length; i += LATEST_BATCH) {
        const res = await client.simplePrice(listed.slice(i, i + LATEST_BATCH));
        for (const [id, quote] of Object.entries(res.data)) {
          if (typeof quote.usd === "number" && quote.usd > 0) out.set(id, quote.usd);
        }
      }
      for (let i = 0; i < onchain.length; i += LATEST_BATCH) {
        const batch = onchain.slice(i, i + LATEST_BATCH);
        const res = await client.onchainSimplePrice(batch.map((id) => mintOf(id)!));
        const prices = res.data.data.attributes.token_prices;
        for (const id of batch) {
          const price = prices[mintOf(id)!];
          if (typeof price === "number" && price > 0) out.set(id, price);
        }
      }
      return out;
    },
  };
}
