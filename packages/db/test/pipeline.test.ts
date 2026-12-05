import { BTC_ID, coinSource, ProviderError, proofHash, solanaCoinId, type ApiReceipt, type Classification, type PricePoint, type ResolvedCoin, type SourcePost } from "@tr/core";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  currentPrices,
  getCall,
  getCallProof,
  getDataMode,
  getFeed,
  getLatestGradedCallId,
  getLeaderboard,
  getOverview,
  getVerdictScorecard,
  gradeOnce,
  ingestPost,
  listProofs,
  recheckPost,
  saveProof,
  seedDemo,
  type ClassifyFn,
  type DbHandle,
  type PricesFactory,
} from "../src";
import { apiReceipts, authors, calls, outcomes, posts, priceSnapshots, verdicts } from "../src/schema";
import { testDb } from "./test-db";

const T0 = Date.UTC(2026, 10, 24, 12, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WIF = solanaCoinId(MINT);

/**
 * A price source the test controls. Listed coins have a point on every hour,
 * Solana tokens on every minute, as the real sources do.
 */
function fakePrices(priceOf: (coinId: string, ts: number) => number | null) {
  const requests: { kind: "historical" | "latest"; coinIds: string[] }[] = [];
  const receipt = (endpoint: string, params: Record<string, string>): ApiReceipt => ({ provider: "coingecko", endpoint, params, httpStatus: 200, errorCode: null, bodySha256: "0".repeat(64), elapsedMs: 1, attempts: 1, fetchedAt: new Date(T0) });
  const state = { now: T0 };
  const factory: PricesFactory = (onReceipt) => ({
    async historical(coinId, from, to) {
      requests.push({ kind: "historical", coinIds: [coinId] });
      const onchain = coinSource(coinId) === "onchain";
      await onReceipt(receipt(onchain ? `/onchain/networks/solana/tokens/${coinId.slice(7)}/ohlcv/minute` : `/coins/${coinId}/market_chart/range`, { from: String(from.getTime()), to: String(to.getTime()) }));
      const step = onchain ? MINUTE : HOUR;
      const points: PricePoint[] = [];
      for (let ts = Math.ceil(from.getTime() / step) * step; ts <= to.getTime(); ts += step) {
        const price = priceOf(coinId, ts);
        if (price !== null) points.push({ ts, priceUsd: price });
      }
      return points;
    },
    async latest(coinIds) {
      requests.push({ kind: "latest", coinIds });
      await onReceipt(receipt("/simple/price", { ids: coinIds.join(",") }));
      return new Map(coinIds.flatMap((id) => { const p = priceOf(id, state.now); return p === null ? [] : [[id, p] as const]; }));
    },
  });
  return { factory, requests, state };
}

const coin = (over: Partial<ResolvedCoin> & Pick<ResolvedCoin, "id" | "symbol">): ResolvedCoin => ({ name: over.symbol, source: coinSource(over.id), address: null, coingeckoId: null, imageUrl: null, matchedBy: "cashtag", ...over });
const WIF_COIN = coin({ id: WIF, symbol: "WIF", address: MINT, matchedBy: "mint" });
const ETH_COIN = coin({ id: "ethereum", symbol: "ETH", coingeckoId: "ethereum" });

const xPost = (postId: string, handle: string, atMs: number, over: Partial<SourcePost> = {}): SourcePost => ({
  postId, handle, displayName: handle, avatarUrl: null, followers: null, postTime: new Date(atMs), text: `call ${postId}`, cashtags: ["WIF"], mintAddresses: [], likes: 7, readFrom: "syndication", ...over,
});

const classified = (direction: "bullish" | "bearish" | null, over: Partial<Classification> = {}): Classification => ({
  status: "classified", isCall: direction !== null, callProbability: direction ? 0.9 : 0.1, newsRepostProbability: 0.1, direction, directionConfidence: 0.9, mainCoinIndex: 0, specificity: 2, inputTokens: 100, ...over,
});
const always = (c: Classification): ClassifyFn => async () => c;

/** WIF doubles a day after T0-8d; ETH rises 10%; BTC rises 5%. */
const POSTED = T0 - 8 * DAY + 7 * MINUTE;
const market = (coinId: string, ts: number): number | null => {
  const later = ts >= POSTED + 20 * HOUR;
  if (coinId === WIF) return later ? 2 : 1;
  if (coinId === "ethereum") return later ? 2200 : 2000;
  if (coinId === BTC_ID) return later ? 63000 : 60000;
  return null;
};

describe("posts checked from a link", () => {
  let handle: DbHandle;
  const prices = fakePrices(market);
  beforeAll(async () => {
    handle = await testDb();
  });
  afterAll(async () => {
    await handle.close();
  });

  it("starts empty", async () => {
    expect(await getDataMode(handle.db)).toBe("empty");
    expect((await getOverview(handle.db)).posts).toBe(0);
  });

  it("stores a Solana-token post, prices it to the minute and grades every horizon already passed", async () => {
    // Act
    const result = await ingestPost(handle.db, { post: xPost("100", "SomeCaller", POSTED), coins: [WIF_COIN], prices: prices.factory, classify: always(classified("bullish")), now: new Date(T0) });

    // Assert
    expect(result).toMatchObject({ status: "created", postId: "100" });
    const [call] = await handle.db.select().from(calls).where(eq(calls.id, result.callId!));
    expect(call).toMatchObject({ coinId: WIF, direction: "bullish", directionSource: "classifier", entryPrice: 1, btcEntryPrice: 60000, drift24hPct: 0 });
    expect(call!.entryPriceAt!.getTime()).toBe(POSTED);

    const graded = await handle.db.select().from(outcomes).where(eq(outcomes.callId, result.callId!));
    const by = Object.fromEntries(graded.map((o) => [o.horizon, o]));
    expect(by["1h"]).toMatchObject({ status: "graded", result: "flat", rawReturnPct: 0 });
    expect(by["24h"]).toMatchObject({ status: "graded", result: "hit", exitPrice: 2, rawReturnPct: 100 });
    expect(by["24h"]!.alphaVsBtcPct).toBeCloseTo(95);
    expect(by["7d"]).toMatchObject({ status: "graded", result: "hit" });

    const [author] = await handle.db.select().from(authors);
    expect(author).toMatchObject({ nickname: "somecaller", handle: "SomeCaller" });
    const [verdict] = await handle.db.select().from(verdicts).where(eq(verdicts.callId, result.callId!));
    expect(verdict!.label).toBe("NO_RECORD");
  });

  it("skips the 1-hour horizon for a listed coin, whose history is hourly, and grades the rest", async () => {
    const result = await ingestPost(handle.db, { post: xPost("101", "SomeCaller", POSTED, { cashtags: ["ETH"] }), coins: [ETH_COIN], prices: prices.factory, classify: always(classified("bearish")), now: new Date(T0) });

    const [call] = await handle.db.select().from(calls).where(eq(calls.id, result.callId!));
    expect(call!.entryPrice).toBe(2000);
    expect(Math.abs(call!.entryPriceAt!.getTime() - POSTED)).toBeLessThanOrEqual(30 * MINUTE);
    const by = Object.fromEntries((await handle.db.select().from(outcomes).where(eq(outcomes.callId, result.callId!))).map((o) => [o.horizon, o]));
    expect(by["1h"]!.status).toBe("skipped");
    expect(by["24h"]).toMatchObject({ status: "graded", result: "miss" });
    expect(by["24h"]!.directionalReturnPct).toBeCloseTo(-10);
  });

  it("opens the call on the coin the classifier picked, not the first one named", async () => {
    const result = await ingestPost(handle.db, { post: xPost("102", "Other", POSTED, { cashtags: ["ETH", "WIF"] }), coins: [ETH_COIN, WIF_COIN], prices: prices.factory, classify: always(classified("bullish", { mainCoinIndex: 1 })), now: new Date(T0) });
    const [call] = await handle.db.select().from(calls).where(eq(calls.id, result.callId!));
    expect(call!.coinId).toBe(WIF);
  });

  it("returns a post already checked as it is, without fetching anything", async () => {
    const before = prices.requests.length;
    const again = await ingestPost(handle.db, { post: xPost("100", "SomeCaller", POSTED, { followers: 4200 }), coins: [WIF_COIN], prices: prices.factory, classify: always(classified("bearish")), now: new Date(T0) });

    expect(again.status).toBe("existing");
    expect(prices.requests.length).toBe(before);
    const [author] = await handle.db.select().from(authors).where(eq(authors.nickname, "somecaller"));
    expect(author!.followers).toBe(4200);
  });

  it("explains posts it cannot grade", async () => {
    const run = (id: string, over: Partial<SourcePost>, coins: ResolvedCoin[], classify?: ClassifyFn) => ingestPost(handle.db, { post: xPost(id, "Explainer", POSTED, over), coins, prices: prices.factory, classify, now: new Date(T0) });

    expect((await run("200", { cashtags: [], mintAddresses: [] }, [])).status).toBe("no_coin");
    expect((await run("201", { cashtags: ["NOPE"] }, [])).status).toBe("unknown_coin");
    expect((await run("202", {}, [WIF_COIN], always(classified(null)))).status).toBe("not_a_call");
    expect((await run("203", {}, [WIF_COIN])).status).toBe("pending_classification");
    expect((await run("204", {}, [WIF_COIN], always({ ...classified(null), status: "unclassified" }))).status).toBe("pending_classification");
    // Posts with no resolvable coin are not stored at all.
    expect((await handle.db.select().from(posts).where(eq(posts.id, "200"))).length).toBe(0);
  });

  it("leaves a post pending when the price source fails, and opens the call on the next check", async () => {
    let down = true;
    const flaky = fakePrices(market);
    const factory: PricesFactory = (onReceipt) => {
      const real = flaky.factory(onReceipt);
      return { ...real, historical: (...args) => (down ? Promise.reject(new ProviderError("CoinGecko is down", "coingecko", "http", null)) : real.historical(...args)) };
    };
    const fresh = coin({ id: solanaCoinId("4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R"), symbol: "RAY", matchedBy: "mint" });
    const priced = fakePrices((id, ts) => (id === fresh.id ? 3 : market(id, ts)));
    const flakyFresh: PricesFactory = (onReceipt) => {
      const real = priced.factory(onReceipt);
      return { ...real, historical: (...args) => (down ? Promise.reject(new ProviderError("CoinGecko is down", "coingecko", "http", null)) : real.historical(...args)) };
    };
    void factory;

    const first = await ingestPost(handle.db, { post: xPost("350", "Other", POSTED), coins: [fresh], prices: flakyFresh, classify: always(classified("bullish")), now: new Date(T0) });
    expect(first).toMatchObject({ status: "pending_classification", callId: null });

    down = false;
    const second = await recheckPost(handle.db, { postId: "350", prices: flakyFresh, classify: always(classified("bullish")), now: new Date(T0) });
    expect(second?.callId).not.toBeNull();
    const [call] = await handle.db.select().from(calls).where(eq(calls.id, second!.callId!));
    expect(call!.entryPrice).toBe(3);
  });

  it("gives no alpha at the 1-hour horizon, where Bitcoin's hourly history cannot show a move", async () => {
    const [call] = await handle.db.select().from(calls).where(eq(calls.postId, "100"));
    const by = Object.fromEntries((await handle.db.select().from(outcomes).where(eq(outcomes.callId, call!.id))).map((o) => [o.horizon, o]));
    expect(by["1h"]!.alphaVsBtcPct).toBeNull();
    expect(by["24h"]!.alphaVsBtcPct).not.toBeNull();
  });

  it("records a closed window with no price as missing, never as zero", async () => {
    const dead = coin({ id: solanaCoinId("So11111111111111111111111111111111111111112"), symbol: "DEAD", matchedBy: "mint" });
    const onlyAtEntry = fakePrices((id, ts) => (id === dead.id ? (ts < POSTED + 30 * MINUTE ? 1 : null) : market(id, ts)));

    const result = await ingestPost(handle.db, { post: xPost("300", "Other", POSTED), coins: [dead], prices: onlyAtEntry.factory, classify: always(classified("bullish")), now: new Date(T0) });

    const rows = await handle.db.select().from(outcomes).where(eq(outcomes.callId, result.callId!));
    expect(rows.map((o) => o.status).sort()).toEqual(["missing", "missing", "missing"]);
    expect(rows.every((o) => o.result === null)).toBe(true);
  });

  it("a re-check grades horizons that have come due since, and nothing else", async () => {
    const recent = T0 - 2 * HOUR;
    const first = await ingestPost(handle.db, { post: xPost("400", "Other", recent), coins: [WIF_COIN], prices: prices.factory, classify: always(classified("bullish")), now: new Date(T0) });
    const horizons = async () => (await handle.db.select().from(outcomes).where(eq(outcomes.callId, first.callId!))).map((o) => o.horizon).sort();
    expect(await horizons()).toEqual(["1h"]);

    const again = await ingestPost(handle.db, { post: xPost("400", "Other", recent), coins: [WIF_COIN], prices: prices.factory, now: new Date(recent + 25 * HOUR) });

    expect(again).toMatchObject({ status: "existing", callId: first.callId });
    expect(await horizons()).toEqual(["1h", "24h"]);
  });

  it("grades later horizons on the scheduled run", async () => {
    const stats = await gradeOnce(handle.db, { now: new Date(T0 + 8 * DAY), prices: prices.factory });
    expect(stats.graded).toBeGreaterThan(0);
    const open = await handle.db.select().from(calls).leftJoin(outcomes, and(eq(outcomes.callId, calls.id), eq(outcomes.horizon, "7d"))).where(eq(calls.postId, "400"));
    expect(open[0]!.outcomes?.status).toBe("graded");
  });

  it("links a call to the receipts of the run that read it, and to later price calls about its coin only", async () => {
    const [call] = await handle.db.select().from(calls).where(eq(calls.postId, "400"));
    const full = (await getCall(handle.db, call!.id))!;

    expect(full.receipts.length).toBeGreaterThan(0);
    expect(full.receipts.every((r) => r.runId === full.post.firstSeenRunId || r.endpoint.includes(MINT))).toBe(true);
    expect(full.receipts.some((r) => r.endpoint.includes("/ohlcv/minute"))).toBe(true);
    expect(await getCall(handle.db, 999_999)).toBeNull();
  });

  it("gives the price now, fetching at most once per coin per five minutes", async () => {
    const live = fakePrices(market);
    live.state.now = T0 + 10 * DAY;
    const at = new Date(live.state.now);

    const first = await currentPrices(handle.db, live.factory, [WIF, WIF, "ethereum"], { now: at });
    const second = await currentPrices(handle.db, live.factory, [WIF, "ethereum"], { now: new Date(at.getTime() + MINUTE) });
    const stored = await currentPrices(handle.db, null, [WIF], { now: new Date(at.getTime() + HOUR) });

    expect(first.get(WIF)).toEqual({ priceUsd: 2, at });
    expect(second.get("ethereum")?.priceUsd).toBe(2200);
    expect(live.requests.filter((r) => r.kind === "latest")).toHaveLength(1);
    expect(stored.get(WIF)?.at).toEqual(at);
    const snaps = await handle.db.select().from(priceSnapshots).where(and(eq(priceSnapshots.coinId, WIF), eq(priceSnapshots.at, at)));
    expect(snaps[0]!.runId).not.toBeNull();
  });

  it("gives a stored call a fingerprint that survives re-reading, and stores each chain proof once", async () => {
    const [call] = await handle.db.select().from(calls).where(eq(calls.postId, "100"));
    const proof = (await getCallProof(handle.db, call!.id))!;

    expect(proof.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(proof.hash).toBe(proofHash(proof.facts));
    expect(proof.payload).toMatchObject({ v: 1, postId: "100", handle: "somecaller", coinId: WIF, direction: "bullish", entryPrice: 1 });
    expect((await getCallProof(handle.db, call!.id))!.hash).toBe(proof.hash);
    expect(await getCallProof(handle.db, 999_999)).toBeNull();

    const row = { callId: call!.id, hash: proof.hash, signature: "sig-1", signer: "wallet-1", cluster: "devnet" as const, slot: 5, blockTime: new Date(T0) };
    expect(await saveProof(handle.db, row)).toBe(true);
    expect(await saveProof(handle.db, row)).toBe(false);
    expect(await listProofs(handle.db, call!.id)).toHaveLength(1);
    expect((await getCall(handle.db, call!.id))!.proofs).toHaveLength(1);
  });

  it("serves the feed and overview, and writes a receipt row per request", async () => {
    const feed = await getFeed(handle.db, { limit: 10 });
    expect(feed.length).toBeGreaterThanOrEqual(4);
    expect(feed[0]).toHaveProperty("coinSource");
    expect((await getOverview(handle.db)).calls).toBe(feed.length);
    expect((await handle.db.select().from(apiReceipts)).length).toBeGreaterThan(5);
  });
});

describe("demo seed", () => {
  it("builds a labelled demo dataset through the real pipeline, without look-ahead", async () => {
    const handle = await testDb();
    const result = await seedDemo(handle.db, { days: 6, now: new Date(T0) });
    expect(result.calls).toBeGreaterThan(100);
    expect(await getDataMode(handle.db)).toBe("demo");

    const board = await getLeaderboard(handle.db);
    expect(board.some((r) => r.ranked)).toBe(true);
    // Ranked rows come first and are ordered by the Wilson lower bound.
    const ranked = board.filter((r) => r.ranked).map((r) => r.wilsonLower!);
    expect(ranked).toEqual([...ranked].sort((a, b) => b - a));

    // Day-one calls were issued before anything was graded, so none can be FOLLOW or FADE.
    const all = await handle.db.select({ postTime: calls.postTime, label: verdicts.label }).from(calls).innerJoin(verdicts, eq(verdicts.callId, calls.id));
    const firstDay = all.filter((f) => f.postTime.getTime() < T0 - 5 * DAY);
    expect(firstDay.length).toBeGreaterThan(0);
    expect(firstDay.every((f) => f.label === "NO_RECORD")).toBe(true);
    // Later on, with records built up, the engine does issue other labels.
    expect(new Set(all.map((f) => f.label)).size).toBeGreaterThan(1);

    // The newest calls are still open, so the latest graded call is an older one.
    const latestGraded = await getLatestGradedCallId(handle.db);
    expect(latestGraded).not.toBeNull();
    expect(latestGraded!).toBeLessThan(Math.max(...(await handle.db.select({ id: calls.id }).from(calls)).map((c) => c.id)));

    const scorecard = await getVerdictScorecard(handle.db);
    expect(scorecard.length).toBeGreaterThan(0);
    await handle.close();
  }, 120_000);
});
