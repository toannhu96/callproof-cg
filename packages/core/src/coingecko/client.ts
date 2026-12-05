import type { z } from "zod";
import { ProviderError, request, type ApiReceipt, type ReceiptSink } from "../http";
import {
  coinSchema,
  keySchema,
  marketChartRangeSchema,
  onchainOhlcvSchema,
  onchainSimplePriceSchema,
  onchainTokenInfoSchema,
  onchainTokenSchema,
  searchSchema,
  simplePriceSchema,
} from "./schemas";

const BASE_URL = "https://pro-api.coingecko.com/api/v3";
const SOLANA = "solana";
/** The most candles one OHLCV call returns. */
export const OHLCV_MAX_LIMIT = 1000;

/**
 * CoinGecko error codes that retrying cannot fix: 10002 missing key, 10005 endpoint
 * not in the plan, 10010 / 10011 key used on the wrong host, 10012 plan data limit.
 */
const PLAN_ERRORS = new Set(["10002", "10005", "10010", "10011", "10012"]);
const PLAN_STATUS = new Set([401, 403]);

export interface CoinGeckoClientOptions {
  apiKey: string;
  /** Override the API host, e.g. a local stand-in server in end-to-end tests. */
  baseUrl?: string;
  fetch?: typeof fetch;
  onReceipt?: ReceiptSink;
  maxAttempts?: number;
  /** Base delay for exponential backoff; tests set this to 0. */
  backoffMs?: number;
  timeoutMs?: number;
}

/** CoinGecko reports errors as `{status:{error_code}}` or `{error_code}`. */
function readErrorCode(json: unknown): string | null {
  if (json === null || typeof json !== "object") return null;
  const body = json as { status?: { error_code?: unknown }; error_code?: unknown };
  const code = body.status?.error_code ?? body.error_code;
  return code === undefined || code === null ? null : String(code);
}

function readErrorMessage(json: unknown): string {
  if (json === null || typeof json !== "object") return "";
  const body = json as { status?: { error_message?: unknown }; error?: unknown };
  const message = body.status?.error_message ?? body.error;
  return typeof message === "string" && message ? `: ${message}` : "";
}

export function createCoinGeckoClient(options: CoinGeckoClientOptions) {
  async function get<S extends z.ZodType>(endpoint: string, params: Record<string, string | number | boolean | undefined>, schema: S): Promise<{ data: z.infer<S>; receipt: ApiReceipt }> {
    const res = await request({
      provider: "coingecko",
      baseUrl: options.baseUrl ?? BASE_URL,
      endpoint,
      params,
      headers: { "x-cg-pro-api-key": options.apiKey },
      fetch: options.fetch,
      onReceipt: options.onReceipt,
      maxAttempts: options.maxAttempts,
      backoffMs: options.backoffMs,
      timeoutMs: options.timeoutMs,
      readErrorCode,
    });
    const code = res.receipt.errorCode;
    if (!res.ok) {
      const kind = res.status === 404 ? "not_found" : (code && PLAN_ERRORS.has(code)) || PLAN_STATUS.has(res.status) ? "plan" : "http";
      throw new ProviderError(`${endpoint} returned HTTP ${res.status} (error_code ${code ?? "none"})${readErrorMessage(res.json)}`, "coingecko", kind, res.receipt);
    }
    const parsed = schema.safeParse(res.json);
    if (!parsed.success) {
      throw new ProviderError(`${endpoint} response did not match the expected shape: ${parsed.error.issues[0]?.message ?? "unknown"}`, "coingecko", "schema", res.receipt);
    }
    return { data: parsed.data, receipt: res.receipt };
  }

  const unix = (d: Date) => Math.floor(d.getTime() / 1000);

  return {
    get,
    /** Coins matching a name or symbol, sorted by market cap. */
    search: (query: string) => get("/search", { query }, searchSchema),
    /** Coin metadata only: contract addresses per platform, and logos. */
    coin: (id: string) =>
      get(`/coins/${encodeURIComponent(id)}`, { localization: false, tickers: false, market_data: false, community_data: false, developer_data: false, sparkline: false }, coinSchema),
    /** Price history of a listed coin. Granularity is chosen by CoinGecko: hourly for past ranges up to 90 days. */
    marketChartRange: (id: string, from: Date, to: Date) => get(`/coins/${encodeURIComponent(id)}/market_chart/range`, { vs_currency: "usd", from: unix(from), to: unix(to) }, marketChartRangeSchema),
    simplePrice: (ids: string[]) => get("/simple/price", { ids: ids.join(","), vs_currencies: "usd" }, simplePriceSchema),
    /** A Solana token by mint address, with its most liquid pool. 404 when CoinGecko does not track it. */
    onchainToken: (mint: string) => get(`/onchain/networks/${SOLANA}/tokens/${mint}`, {}, onchainTokenSchema),
    onchainTokenInfo: (mint: string) => get(`/onchain/networks/${SOLANA}/tokens/${mint}/info`, {}, onchainTokenInfoSchema),
    /**
     * One-minute candles of a token's most liquid pool, ending at `before`.
     * Quiet minutes are filled from the previous close, and pools that have gone
     * inactive are still read, so a token that died keeps a price history.
     */
    onchainTokenOhlcv: (mint: string, before: Date, limit: number) =>
      get(
        `/onchain/networks/${SOLANA}/tokens/${mint}/ohlcv/minute`,
        { aggregate: 1, before_timestamp: unix(before), limit: Math.min(Math.max(1, Math.trunc(limit)), OHLCV_MAX_LIMIT), currency: "usd", include_empty_intervals: true, include_inactive_source: true },
        onchainOhlcvSchema,
      ),
    onchainSimplePrice: (mints: string[]) => get(`/onchain/simple/networks/${SOLANA}/token_price/${mints.join(",")}`, { include_inactive_source: true }, onchainSimplePriceSchema),
    key: () => get("/key", {}, keySchema),
  };
}

export type CoinGeckoClient = ReturnType<typeof createCoinGeckoClient>;

/** True when the key itself cannot be used (as opposed to one endpoint being outside the plan). */
export function isKeyUnusable(error: unknown): boolean {
  return error instanceof ProviderError && error.provider === "coingecko" && error.kind === "plan" && error.receipt?.errorCode !== "10005";
}
