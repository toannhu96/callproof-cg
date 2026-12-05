import type { CoinGeckoClient } from "./coingecko/client";
import type { SearchCoin } from "./coingecko/schemas";
import { CLASSIFIER } from "./config";
import { ProviderError } from "./http";
import { solanaCoinId, type CoinSource } from "./provider";

const SOLANA_PLATFORM = "solana";

/** A coin a post names, confirmed to exist on CoinGecko. */
export interface ResolvedCoin {
  /** "bitcoin" for a listed coin, "solana:<mint>" for a Solana token. */
  id: string;
  symbol: string;
  name: string | null;
  source: CoinSource;
  /** Mint address, for Solana tokens. */
  address: string | null;
  /** CoinGecko coin id when the coin is listed there. */
  coingeckoId: string | null;
  imageUrl: string | null;
  /** How the post named it. */
  matchedBy: "mint" | "cashtag";
}

/** A lookup that finds nothing is an answer; anything else is a failure worth surfacing. */
async function orNullWhenMissing<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ProviderError && error.kind === "not_found") return null;
    throw error;
  }
}

/**
 * Among coins sharing a symbol, the one with the best market-cap rank.
 * Unranked coins are ignored unless nothing else matches: a cashtag almost
 * always means the well-known coin, not a namesake.
 */
export function pickBySymbol(coins: readonly SearchCoin[], symbol: string): SearchCoin | null {
  const wanted = symbol.toLowerCase();
  const matches = coins.filter((c) => c.symbol.toLowerCase() === wanted);
  const ranked = matches.filter((c) => typeof c.market_cap_rank === "number").sort((a, b) => a.market_cap_rank! - b.market_cap_rank!);
  return ranked[0] ?? matches[0] ?? null;
}

async function resolveMint(client: CoinGeckoClient, mint: string): Promise<ResolvedCoin | null> {
  const res = await orNullWhenMissing(() => client.onchainToken(mint));
  if (!res) return null;
  const token = res.data.data.attributes;
  if (!token.symbol) return null;
  return {
    id: solanaCoinId(token.address),
    symbol: token.symbol.toUpperCase(),
    name: token.name ?? null,
    source: "onchain",
    address: token.address,
    coingeckoId: token.coingecko_coin_id ?? null,
    imageUrl: token.image_url ?? null,
    matchedBy: "mint",
  };
}

async function resolveCashtag(client: CoinGeckoClient, symbol: string): Promise<ResolvedCoin | null> {
  const search = await client.search(symbol);
  const hit = pickBySymbol(search.data.coins, symbol);
  if (!hit) return null;
  const detail = await orNullWhenMissing(() => client.coin(hit.id));
  // Only a coin native to Solana is priced from its pool. A coin from another chain may also
  // have a bridged Solana address, whose thin pool is not that coin's market price.
  const mint = detail?.data.asset_platform_id === SOLANA_PLATFORM ? detail.data.platforms?.[SOLANA_PLATFORM] || null : null;
  const imageUrl = detail?.data.image?.small ?? detail?.data.image?.thumb ?? hit.large ?? hit.thumb ?? null;
  // A listed Solana-native coin is priced from its pool: minute candles instead of hourly points.
  return {
    id: mint ? solanaCoinId(mint) : hit.id,
    symbol: hit.symbol.toUpperCase(),
    name: hit.name,
    source: mint ? "onchain" : "coingecko",
    address: mint,
    coingeckoId: hit.id,
    imageUrl,
    matchedBy: "cashtag",
  };
}

/**
 * The coins a post names, in the order it names them: mint addresses first
 * (they are unambiguous), then cashtags. Code builds this list, so the model
 * that later picks the main coin can only choose from coins that exist.
 */
export async function resolveCoins(client: CoinGeckoClient, post: { cashtags: readonly string[]; mintAddresses: readonly string[] }): Promise<ResolvedCoin[]> {
  const resolved: ResolvedCoin[] = [];
  const seen = new Set<string>();
  const add = (coin: ResolvedCoin | null) => {
    if (!coin || seen.has(coin.id)) return;
    seen.add(coin.id);
    resolved.push(coin);
  };

  for (const mint of post.mintAddresses.slice(0, CLASSIFIER.maxCandidates)) add(await resolveMint(client, mint));
  for (const symbol of post.cashtags.slice(0, CLASSIFIER.maxCandidates)) {
    if (resolved.length >= CLASSIFIER.maxCandidates) break;
    add(await resolveCashtag(client, symbol));
  }
  return resolved.slice(0, CLASSIFIER.maxCandidates);
}
