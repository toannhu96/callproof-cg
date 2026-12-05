import "server-only";
import { classifyPost, createCoinGeckoClient, createCoinGeckoPrices, type CoinGeckoClient, type FetchPostOptions, type ReceiptSink } from "@tr/core";
import type { ClassifyFn, PricesFactory } from "@tr/db";

/** CoinGecko client factory bound to this deployment's key and optional test host; null without a key. */
export function coinGeckoFactory(): ((onReceipt: ReceiptSink) => CoinGeckoClient) | null {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) return null;
  return (onReceipt) => createCoinGeckoClient({ apiKey, onReceipt, baseUrl: process.env.COINGECKO_API_BASE || undefined });
}

/** Price source backed by CoinGecko; null without a key. */
export function pricesFactory(): PricesFactory | null {
  const client = coinGeckoFactory();
  return client ? (onReceipt) => createCoinGeckoPrices(client(onReceipt)) : null;
}

/** Claude classifier, or undefined when no Anthropic key is configured (posts then stay pending). */
export function classifier(): ClassifyFn | undefined {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return undefined;
  return (post, onReceipt) => classifyPost(post, { apiKey, onReceipt, baseUrl: process.env.ANTHROPIC_API_BASE || undefined });
}

/** How to read X posts here: free endpoints always, the X API only when a token is set. */
export function xReaderOptions(onReceipt: ReceiptSink): FetchPostOptions {
  return {
    onReceipt,
    bearerToken: process.env.X_BEARER_TOKEN || undefined,
    bases: { syndication: process.env.X_SYNDICATION_BASE || undefined, oembed: process.env.X_OEMBED_BASE || undefined, api: process.env.X_API_BASE || undefined },
  };
}
