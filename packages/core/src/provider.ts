import { PRICING } from "./config";
import type { PricePoint } from "./types";

/**
 * Coin ids are strings:
 *   "bitcoin"            a coin listed on CoinGecko, priced from its market chart (hourly)
 *   "solana:<mint>"      a Solana token, priced from its most liquid pool (1-minute candles)
 */
export type CoinSource = "coingecko" | "onchain";

const SOLANA_PREFIX = "solana:";

export const BTC_ID = "bitcoin";

export function solanaCoinId(mint: string): string {
  return `${SOLANA_PREFIX}${mint}`;
}

export function coinSource(coinId: string): CoinSource {
  return coinId.startsWith(SOLANA_PREFIX) ? "onchain" : "coingecko";
}

/** The mint address of an onchain coin id, or null for a listed coin. */
export function mintOf(coinId: string): string | null {
  return coinId.startsWith(SOLANA_PREFIX) ? coinId.slice(SOLANA_PREFIX.length) : null;
}

/** How far a stored price may be from the wanted time and still stand in for it. */
export function priceToleranceMs(coinId: string): number {
  return PRICING[coinSource(coinId)].toleranceMs;
}

/** The timing uncertainty the price source adds; feeds `horizonAllowed`. */
export function priceTimeErrorMs(coinId: string): number {
  return PRICING[coinSource(coinId)].timeErrorMs;
}

/** How far around a wanted time to ask the source for history. */
export function pricePadMs(coinId: string): number {
  return PRICING[coinSource(coinId)].padMs;
}

/**
 * Where prices come from. The pipeline depends on this, not on a vendor client.
 * Implementations write a receipt for every HTTP call they make.
 */
export interface PriceProvider {
  /** Price points for one coin between two times, ascending. */
  historical(coinId: string, from: Date, to: Date): Promise<PricePoint[]>;
  /** Latest USD price per coin id; coins the source cannot price are left out. */
  latest(coinIds: string[]): Promise<Map<string, number>>;
}
