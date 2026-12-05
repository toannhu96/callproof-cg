import { createHash } from "node:crypto";

export type Provider = "coingecko" | "x" | "anthropic";

/** One row per HTTP call: enough to show a judge the exact request behind a number. */
export interface ApiReceipt {
  provider: Provider;
  /** Path for CoinGecko and Anthropic; full URL without query for X, which uses several hosts. */
  endpoint: string;
  params: Record<string, string>;
  httpStatus: number;
  errorCode: string | null;
  bodySha256: string;
  elapsedMs: number;
  attempts: number;
  fetchedAt: Date;
}

export type ReceiptSink = (receipt: ApiReceipt) => void | Promise<void>;

export type ProviderErrorKind = "http" | "schema" | "network" | "plan" | "not_found";

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly provider: Provider,
    readonly kind: ProviderErrorKind,
    readonly receipt: ApiReceipt | null,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const DEFAULT_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 1500;
const DEFAULT_TIMEOUT_MS = 10_000;

export interface RequestOptions {
  provider: Provider;
  /** Scheme and host (and any fixed path prefix) the endpoint is appended to. */
  baseUrl: string;
  endpoint: string;
  /** What the receipt records as the endpoint; defaults to `endpoint`. */
  receiptEndpoint?: string;
  params?: Record<string, string | number | boolean | undefined>;
  /** Query params that are sent but kept out of the receipt (e.g. tokens). */
  hiddenParams?: Record<string, string>;
  headers?: Record<string, string>;
  method?: "GET" | "POST";
  body?: unknown;
  fetch?: typeof fetch;
  onReceipt?: ReceiptSink;
  maxAttempts?: number;
  backoffMs?: number;
  timeoutMs?: number;
  /** Pull the provider's own error code out of a parsed body. */
  readErrorCode?: (json: unknown) => string | null;
}

export interface RawResponse {
  status: number;
  ok: boolean;
  text: string;
  /** Parsed body, or null when the body was not JSON. */
  json: unknown;
  receipt: ApiReceipt;
}

function cleanParams(params: RequestOptions["params"]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) out[k] = String(v);
  return out;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null; // some refusals are HTML; the receipt still records them
  }
}

/**
 * One HTTP call with retries on 429/5xx and network errors. Every attempt that
 * gets a response writes a receipt. The caller decides what a non-2xx means.
 */
export async function request(options: RequestOptions): Promise<RawResponse> {
  const doFetch = options.fetch ?? fetch;
  const maxAttempts = options.maxAttempts ?? DEFAULT_ATTEMPTS;
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  const params = cleanParams(options.params);
  const query = new URLSearchParams({ ...params, ...(options.hiddenParams ?? {}) }).toString();
  const url = `${options.baseUrl}${options.endpoint}${query ? `?${query}` : ""}`;
  const endpoint = options.receiptEndpoint ?? options.endpoint;

  let networkError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const started = Date.now();
    let res: Response;
    let text: string;
    try {
      res = await doFetch(url, {
        method: options.method ?? "GET",
        headers: { Accept: "application/json", ...(options.body === undefined ? {} : { "Content-Type": "application/json" }), ...options.headers },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      text = await res.text();
    } catch (cause) {
      networkError = cause;
      if (attempt < maxAttempts) await sleep(backoffMs * 2 ** (attempt - 1));
      continue;
    }

    const json = parseJson(text);
    const receipt: ApiReceipt = {
      provider: options.provider,
      endpoint,
      params,
      httpStatus: res.status,
      errorCode: options.readErrorCode?.(json) ?? null,
      bodySha256: createHash("sha256").update(text).digest("hex"),
      elapsedMs: Date.now() - started,
      attempts: attempt,
      fetchedAt: new Date(),
    };
    await options.onReceipt?.(receipt);

    if (RETRYABLE_STATUS.has(res.status) && attempt < maxAttempts) {
      await sleep(backoffMs * 2 ** (attempt - 1));
      continue;
    }
    return { status: res.status, ok: res.ok, text, json, receipt };
  }
  throw new ProviderError(`network error calling ${endpoint}: ${String(networkError)}`, options.provider, "network", null);
}

const COINGECKO_PUBLIC_BASE = "https://pro-api.coingecko.com/api/v3";

/**
 * A copy-pasteable command that reproduces a receipt with the reader's own key.
 * Null for calls that cannot be replayed from the receipt alone.
 */
export function receiptToCurl(receipt: Pick<ApiReceipt, "provider" | "endpoint" | "params">): string | null {
  const query = new URLSearchParams(receipt.params).toString();
  const suffix = query ? `?${query}` : "";
  if (receipt.provider === "coingecko") {
    return `curl -sS -H "x-cg-pro-api-key: $COINGECKO_API_KEY" "${COINGECKO_PUBLIC_BASE}${receipt.endpoint}${suffix}"`;
  }
  if (receipt.provider === "x") {
    const auth = receipt.endpoint.includes("api.x.com") ? ` -H "Authorization: Bearer $X_BEARER_TOKEN"` : "";
    return `curl -sS${auth} "${receipt.endpoint}${suffix}"`;
  }
  return null;
}
