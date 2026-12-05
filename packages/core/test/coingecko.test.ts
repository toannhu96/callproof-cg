import { describe, expect, it } from "vitest";
import { createCoinGeckoClient, createCoinGeckoPrices, isKeyUnusable, ProviderError, receiptToCurl, solanaCoinId } from "../src";
import { fakeFetch, receiptLog } from "./helpers";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const client = (routes: Parameters<typeof fakeFetch>[0], log = receiptLog()) => {
  const fake = fakeFetch(routes);
  return { cg: createCoinGeckoClient({ apiKey: "secret-key", fetch: fake.fetch, onReceipt: log.onReceipt, backoffMs: 0, baseUrl: "https://cg.test/api/v3" }), fake, log };
};

describe("coingecko client", () => {
  it("sends the key as a header and records a receipt without it", async () => {
    // Arrange
    const { cg, fake, log } = client({ "/api/v3/search": { body: { coins: [] } } });

    // Act
    await cg.search("BTC");

    // Assert
    expect(new Headers(fake.calls[0]!.init?.headers).get("x-cg-pro-api-key")).toBe("secret-key");
    expect(fake.calls[0]!.url.searchParams.get("query")).toBe("BTC");
    expect(log.receipts).toHaveLength(1);
    expect(log.receipts[0]).toMatchObject({ provider: "coingecko", endpoint: "/search", params: { query: "BTC" }, httpStatus: 200, attempts: 1 });
    expect(JSON.stringify(log.receipts[0])).not.toContain("secret-key");
  });

  it("retries a 429 and then succeeds", async () => {
    let n = 0;
    const { cg, log } = client({ "/api/v3/search": () => (++n === 1 ? { status: 429, body: {} } : { body: { coins: [] } }) });

    await cg.search("SOL");

    expect(log.receipts.map((r) => r.httpStatus)).toEqual([429, 200]);
    expect(log.receipts[1]!.attempts).toBe(2);
  });

  it("reports an endpoint outside the plan as a plan error and does not call the key unusable", async () => {
    const { cg } = client({ "/api/v3/onchain": { status: 401, body: { status: { error_code: 10005, error_message: "This request is limited to paid plans" } } } });

    const error = await cg.onchainToken(MINT).catch((e) => e);

    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ kind: "plan", provider: "coingecko" });
    expect(error.receipt.errorCode).toBe("10005");
    expect(isKeyUnusable(error)).toBe(false);
  });

  it("calls a missing key unusable", async () => {
    const { cg } = client({ "/api/v3/key": { status: 401, body: { status: { error_code: 10002, error_message: "API Key Missing" } } } });
    expect(isKeyUnusable(await cg.key().catch((e) => e))).toBe(true);
  });

  it("reports an untracked token as not_found", async () => {
    const { cg } = client({ "/api/v3/onchain": { status: 404, body: { errors: [{ status: "404", title: "Not Found" }] } } });
    await expect(cg.onchainToken(MINT)).rejects.toMatchObject({ kind: "not_found" });
  });

  it("rejects a response of the wrong shape", async () => {
    const { cg } = client({ "/api/v3/coins/bitcoin/market_chart/range": { body: { prices: "nope" } } });
    await expect(cg.marketChartRange("bitcoin", new Date(0), new Date(1000))).rejects.toMatchObject({ kind: "schema" });
  });

  it("asks for filled one-minute candles, inactive pools included, capped at 1000", async () => {
    const { cg, fake } = client({ "/api/v3/onchain": { body: { data: { attributes: { ohlcv_list: [] } } } } });

    await cg.onchainTokenOhlcv(MINT, new Date("2026-12-01T00:10:00Z"), 5000);

    const q = fake.calls[0]!.url.searchParams;
    expect(fake.calls[0]!.url.pathname).toBe(`/api/v3/onchain/networks/solana/tokens/${MINT}/ohlcv/minute`);
    expect(q.get("before_timestamp")).toBe(String(Date.parse("2026-12-01T00:10:00Z") / 1000));
    expect(q.get("limit")).toBe("1000");
    expect(q.get("include_empty_intervals")).toBe("true");
    expect(q.get("include_inactive_source")).toBe("true");
  });

  it("turns a receipt into a curl line that names the key variable, not the key", () => {
    const curl = receiptToCurl({ provider: "coingecko", endpoint: "/simple/price", params: { ids: "bitcoin", vs_currencies: "usd" } });
    expect(curl).toBe('curl -sS -H "x-cg-pro-api-key: $COINGECKO_API_KEY" "https://pro-api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd"');
    expect(receiptToCurl({ provider: "anthropic", endpoint: "/v1/messages", params: {} })).toBeNull();
  });
});

describe("coingecko prices", () => {
  it("reads a listed coin's history from its market chart, dropping empty points", async () => {
    const { cg } = client({ "/api/v3/coins/bitcoin/market_chart/range": { body: { prices: [[2000, 61000], [1000, 60000], [3000, null]] } } });

    const points = await createCoinGeckoPrices(cg).historical("bitcoin", new Date(0), new Date(5000));

    expect(points).toEqual([
      { ts: 1000, priceUsd: 60000 },
      { ts: 2000, priceUsd: 61000 },
    ]);
  });

  it("reads a Solana token's history from pool candles, using each candle's open, inside the window only", async () => {
    const t = Date.parse("2026-12-01T00:00:00Z") / 1000;
    const { cg, fake } = client({
      "/api/v3/onchain": { body: { data: { attributes: { ohlcv_list: [[t + 120, 3, 9, 1, 4, 10], [t + 60, 2, 9, 1, 3, 10], [t, 1, 9, 1, 2, 10], [t - 60, 0.5, 9, 1, 1, 10]] } } } },
    });

    const points = await createCoinGeckoPrices(cg).historical(solanaCoinId(MINT), new Date(t * 1000), new Date((t + 120) * 1000));

    expect(points.map((p) => p.priceUsd)).toEqual([1, 2, 3]);
    expect(fake.calls[0]!.url.searchParams.get("limit")).toBe("3");
  });

  it("prices listed coins and Solana tokens now through their own endpoints", async () => {
    const { cg, fake } = client({
      "/api/v3/simple/price": { body: { bitcoin: { usd: 60000 }, ghost: {} } },
      "/api/v3/onchain/simple": { body: { data: { attributes: { token_prices: { [MINT]: "0.000021" } } } } },
    });

    const prices = await createCoinGeckoPrices(cg).latest(["bitcoin", "ghost", solanaCoinId(MINT), "bitcoin"]);

    expect(Object.fromEntries(prices)).toEqual({ bitcoin: 60000, [solanaCoinId(MINT)]: 0.000021 });
    expect(fake.calls).toHaveLength(2);
  });
});
