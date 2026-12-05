import {
  BTC_ID,
  buildAuthorRecord,
  decideVerdict,
  gradeCall,
  HORIZONS,
  horizonAllowed,
  pctChange,
  pricePadMs,
  priceTimeErrorMs,
  priceToleranceMs,
  PRIMARY_HORIZON,
  ProviderError,
  type ApiReceipt,
  type AuthorRecord,
  type Classification,
  type Direction,
  type PostForClassification,
  type PriceProvider,
  type ReceiptSink,
  type ResolvedCoin,
  type SourcePost,
} from "@tr/core";
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "./client";
import { apiReceipts, authors, authorStats, calls, coins, outcomes, postCoins, posts, priceSnapshots, runs, verdicts } from "./schema";

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** Lookbacks priced around a post: at it, and 1h / 24h before it for the "late call" check. */
const ENTRY_LOOKBACKS_MS = [0, HOUR, 24 * HOUR];

/** Reads one post's text; every HTTP call it makes is reported to `onReceipt`. */
export type ClassifyFn = (post: PostForClassification, onReceipt: ReceiptSink) => Promise<Classification>;
/** Builds a price source whose HTTP calls are reported to `onReceipt`. */
export type PricesFactory = (onReceipt: ReceiptSink) => PriceProvider;
type RunKind = "grade" | "seed" | "ingest";

/* ------------------------------------------------------------------ helpers */

export async function startRun(db: Db, kind: RunKind, at: Date = new Date()): Promise<number> {
  const [row] = await db.insert(runs).values({ kind, startedAt: at }).returning({ id: runs.id });
  return row!.id;
}

export async function finishRun(db: Db, runId: number, stats: Record<string, unknown>, error?: string, at: Date = new Date()) {
  await db.update(runs).set({ finishedAt: at, stats, error: error ?? null }).where(eq(runs.id, runId));
}

export function receiptWriter(db: Db, runId: number): (r: ApiReceipt) => Promise<void> {
  return async (r) => {
    await db.insert(apiReceipts).values({ ...r, runId });
  };
}

/** Nearest stored price to `at`, or null when none is within the coin's tolerance. */
export async function nearestPrice(db: Db, coinId: string, at: Date, toleranceMs: number = priceToleranceMs(coinId)) {
  const rows = await db
    .select({ at: priceSnapshots.at, priceUsd: priceSnapshots.priceUsd })
    .from(priceSnapshots)
    .where(
      and(
        eq(priceSnapshots.coinId, coinId),
        gte(priceSnapshots.at, new Date(at.getTime() - toleranceMs)),
        lte(priceSnapshots.at, new Date(at.getTime() + toleranceMs)),
      ),
    );
  let best: { at: Date; priceUsd: number } | null = null;
  for (const row of rows) {
    if (!best || Math.abs(row.at.getTime() - at.getTime()) < Math.abs(best.at.getTime() - at.getTime())) best = row;
  }
  return best;
}

async function driftPct(db: Db, coinId: string, at: Date, lookbackMs: number, priceNow: number): Promise<number | null> {
  const before = await nearestPrice(db, coinId, new Date(at.getTime() - lookbackMs));
  return before ? pctChange(before.priceUsd, priceNow) : null;
}

export async function loadAuthorRecord(db: Db, authorId: number): Promise<AuthorRecord> {
  const rows = await db
    .select({ result: outcomes.result, directionalReturnPct: outcomes.directionalReturnPct, alphaVsBtcPct: outcomes.alphaVsBtcPct })
    .from(outcomes)
    .innerJoin(calls, eq(calls.id, outcomes.callId))
    .where(and(eq(calls.authorId, authorId), eq(outcomes.horizon, PRIMARY_HORIZON), eq(outcomes.status, "graded")));
  return buildAuthorRecord(rows.map((r) => ({ result: r.result!, directionalReturnPct: r.directionalReturnPct!, alphaVsBtcPct: r.alphaVsBtcPct })));
}

/** Store coins that CoinGecko confirmed exist; names and logos are refreshed on every sighting. */
export async function upsertCoins(db: Db, resolved: readonly ResolvedCoin[]) {
  if (resolved.length === 0) return;
  await db
    .insert(coins)
    .values(resolved.map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, source: c.source, address: c.address, coingeckoId: c.coingeckoId, imageUrl: c.imageUrl })))
    .onConflictDoUpdate({
      target: coins.id,
      set: { symbol: sql`excluded.symbol`, name: sql`coalesce(excluded.name, ${coins.name})`, coingeckoId: sql`coalesce(excluded.coingecko_id, ${coins.coingeckoId})`, imageUrl: sql`coalesce(excluded.image_url, ${coins.imageUrl})` },
    });
}

/** BTC is the benchmark for alpha, so it must exist as a coin before its prices are stored. */
async function ensureBenchmarkCoin(db: Db) {
  await db.insert(coins).values({ id: BTC_ID, symbol: "BTC", name: "Bitcoin", source: "coingecko", coingeckoId: BTC_ID }).onConflictDoNothing();
}

/* ------------------------------------------------------------- call creation */

/**
 * Open a call on one coin of a classified post: capture the entry price from
 * stored snapshots, and issue a verdict from the author's record *as it stands
 * now* (no look-ahead).
 */
export async function createCallForPost(
  db: Db,
  args: { postId: string; authorId: number; coinId: string; postTime: Date; direction: Direction; directionSource: "classifier" | "demo"; specificity: number | null },
): Promise<number | null> {
  const { coinId } = args;
  const entry = await nearestPrice(db, coinId, args.postTime);
  const btcEntry = coinId === BTC_ID ? null : await nearestPrice(db, BTC_ID, args.postTime);
  const drift1h = entry ? await driftPct(db, coinId, args.postTime, HOUR, entry.priceUsd) : null;
  const drift24h = entry ? await driftPct(db, coinId, args.postTime, 24 * HOUR, entry.priceUsd) : null;

  const [row] = await db
    .insert(calls)
    .values({
      postId: args.postId,
      coinId,
      authorId: args.authorId,
      direction: args.direction,
      directionSource: args.directionSource,
      postTime: args.postTime,
      entryPrice: entry?.priceUsd ?? null,
      entryPriceAt: entry?.at ?? null,
      btcEntryPrice: btcEntry?.priceUsd ?? null,
      drift1hPct: drift1h,
      drift24hPct: drift24h,
    })
    .onConflictDoNothing()
    .returning({ id: calls.id });
  if (!row) return null;

  const record = await loadAuthorRecord(db, args.authorId);
  const verdict = decideVerdict({ record, direction: args.direction, drift1hPct: drift1h, drift24hPct: drift24h, specificity: args.specificity });
  await db
    .insert(verdicts)
    .values({ callId: row.id, label: verdict.label, reasons: verdict.reasons, inputs: verdict.inputs as unknown as Record<string, unknown> })
    .onConflictDoNothing();
  return row.id;
}

/** The (coin, time) pairs a new call needs priced: the coin and BTC at the post and before it. */
function entryWants(coinId: string, postTime: Date): PriceWant[] {
  return ENTRY_LOOKBACKS_MS.flatMap((back) => {
    const at = new Date(postTime.getTime() - back);
    return coinId === BTC_ID ? [{ coinId, at }] : [{ coinId, at }, { coinId: BTC_ID, at }];
  });
}

/**
 * Turn pending posts into calls, oldest first. The classifier reads the text
 * and picks which of the post's coins it is about; prices around the post are
 * then fetched for that coin and the call is opened. Without a classifier,
 * posts stay pending.
 */
export async function classifyPending(
  db: Db,
  opts: { classify?: ClassifyFn; prices?: PriceProvider; limit: number; runId: number; now?: Date; postIds?: string[] },
) {
  const now = opts.now ?? new Date();
  const pending = await db
    .select({ id: posts.id, authorId: posts.authorId, text: posts.text, postTime: posts.postTime })
    .from(posts)
    .where(and(eq(posts.classStatus, "pending"), opts.postIds ? inArray(posts.id, opts.postIds) : undefined))
    .orderBy(posts.postTime)
    .limit(opts.limit);

  let classified = 0;
  let callsCreated = 0;
  const onReceipt = receiptWriter(db, opts.runId);
  for (const post of pending) {
    const candidates = await db.select({ coinId: postCoins.coinId, symbol: coins.symbol }).from(postCoins).innerJoin(coins, eq(coins.id, postCoins.coinId)).where(eq(postCoins.postId, post.id)).orderBy(postCoins.position);
    if (candidates.length === 0) {
      await db.update(posts).set({ classStatus: "unclassified" }).where(eq(posts.id, post.id));
      continue;
    }
    if (!opts.classify) continue; // stays pending until a classifier is configured

    const c = await opts.classify({ text: post.text, candidateSymbols: candidates.map((t) => t.symbol) }, onReceipt);
    await db
      .update(posts)
      .set({ classStatus: c.status, callProbability: c.callProbability, newsProbability: c.newsRepostProbability, directionConfidence: c.directionConfidence, specificity: c.specificity })
      .where(eq(posts.id, post.id));
    if (c.status === "classified") classified++;

    const coinId = c.mainCoinIndex === null ? undefined : candidates[c.mainCoinIndex]?.coinId;
    if (!c.isCall || !c.direction || coinId === undefined) continue;
    if (opts.prices) {
      const fetched = await ensurePrices(db, opts.prices, entryWants(coinId, post.postTime), opts.runId, now);
      // The price source failed and there is no entry price: opening the call now would fix it
      // as "no price" for good. Leave the post pending so the next check tries again.
      if (fetched.failed > 0 && !(await nearestPrice(db, coinId, post.postTime))) {
        await db.update(posts).set({ classStatus: "pending" }).where(eq(posts.id, post.id));
        if (c.status === "classified") classified--;
        continue;
      }
    }
    const id = await createCallForPost(db, { postId: post.id, authorId: post.authorId, coinId, postTime: post.postTime, direction: c.direction, directionSource: "classifier", specificity: c.specificity });
    if (id !== null) callsCreated++;
  }
  return { classified, callsCreated };
}

/* -------------------------------------------------------------------- grader */

export interface GradeStats {
  graded: number;
  missing: number;
  skipped: number;
  authorsUpdated: number;
}

/** Most calls graded per horizon in one pass; the rest are picked up by the next pass. */
const GRADE_BATCH = 500;

/** The post-time uncertainty for grading: the post's own, or the price source's if larger. */
function gradingTimeErrorMs(coinId: string, postTimeErrorMs: number): number {
  return Math.max(postTimeErrorMs, priceTimeErrorMs(coinId));
}

/** Grade every call whose horizon has closed and that has no outcome yet. */
export async function gradeOnce(
  db: Db,
  opts: {
    now?: Date;
    recordRun?: boolean;
    /** When given, missing exit prices are fetched from price history. */
    prices?: PricesFactory;
    /** Grade only these calls (used right after a post link is checked). */
    callIds?: number[];
    /** Attribute price fetches to this run when the grader does not record its own (recordRun: false). */
    receiptRunId?: number;
  } = {},
): Promise<GradeStats> {
  const now = opts.now ?? new Date();
  const runId = opts.recordRun === false ? null : await startRun(db, "grade", now);
  const stats: GradeStats = { graded: 0, missing: 0, skipped: 0, authorsUpdated: 0 };
  const touchedAuthors = new Set<number>();
  const priceRunId = runId ?? opts.receiptRunId ?? null;
  const prices = opts.prices && priceRunId !== null ? opts.prices(receiptWriter(db, priceRunId)) : null;

  for (const horizon of HORIZONS) {
    const due = await db
      .select({ id: calls.id, coinId: calls.coinId, authorId: calls.authorId, direction: calls.direction, postTime: calls.postTime, entryPrice: calls.entryPrice, btcEntryPrice: calls.btcEntryPrice, timeErrorMs: posts.timeErrorMs })
      .from(calls)
      .innerJoin(posts, eq(posts.id, calls.postId))
      .leftJoin(outcomes, and(eq(outcomes.callId, calls.id), eq(outcomes.horizon, horizon.key)))
      .where(and(isNull(outcomes.callId), lte(calls.postTime, new Date(now.getTime() - horizon.ms)), opts.callIds ? inArray(calls.id, opts.callIds) : undefined))
      .orderBy(calls.id)
      .limit(GRADE_BATCH);
    const allowed = (c: (typeof due)[number]) => horizonAllowed(horizon.ms, gradingTimeErrorMs(c.coinId, c.timeErrorMs));

    if (prices) {
      const wants = due.filter((c) => c.entryPrice !== null && allowed(c)).flatMap((c) => {
        const at = new Date(c.postTime.getTime() + horizon.ms);
        return c.coinId === BTC_ID ? [{ coinId: c.coinId, at }] : [{ coinId: c.coinId, at }, { coinId: BTC_ID, at }];
      });
      await ensurePrices(db, prices, wants, priceRunId, now);
    }

    for (const call of due) {
      if (!allowed(call)) {
        await db.insert(outcomes).values({ callId: call.id, horizon: horizon.key, status: "skipped", gradedAt: now }).onConflictDoNothing();
        stats.skipped++;
        continue;
      }
      const exitAt = new Date(call.postTime.getTime() + horizon.ms);
      const exit = call.entryPrice === null ? null : await nearestPrice(db, call.coinId, exitAt);

      if (call.entryPrice === null || !exit) {
        // Wait for a late price only while one could still arrive.
        const stillPossible = call.entryPrice !== null && now.getTime() < exitAt.getTime() + priceToleranceMs(call.coinId);
        if (stillPossible) continue;
        await db.insert(outcomes).values({ callId: call.id, horizon: horizon.key, status: "missing", gradedAt: now }).onConflictDoNothing();
        stats.missing++;
        continue;
      }

      // Bitcoin's history is hourly: over a 1-hour window its entry and exit can be the same point, so no alpha is given.
      const btcComparable = call.coinId !== BTC_ID && call.btcEntryPrice !== null && horizonAllowed(horizon.ms, priceTimeErrorMs(BTC_ID));
      const btcExit = btcComparable ? await nearestPrice(db, BTC_ID, exitAt) : null;
      const o = gradeCall({
        horizon: horizon.key,
        direction: call.direction,
        entryPrice: call.entryPrice,
        exitPrice: exit.priceUsd,
        btcEntryPrice: btcExit ? call.btcEntryPrice : null,
        btcExitPrice: btcExit?.priceUsd ?? null,
      });
      await db
        .insert(outcomes)
        .values({
          callId: call.id,
          horizon: horizon.key,
          status: "graded",
          exitPrice: o.exitPrice,
          exitPriceAt: exit.at,
          rawReturnPct: o.rawReturnPct,
          directionalReturnPct: o.directionalReturnPct,
          alphaVsBtcPct: o.alphaVsBtcPct,
          result: o.result,
          gradedAt: now,
        })
        .onConflictDoNothing();
      stats.graded++;
      touchedAuthors.add(call.authorId);
    }
  }

  if (touchedAuthors.size > 0) {
    await recomputeStats(db, [...touchedAuthors], now);
    stats.authorsUpdated = touchedAuthors.size;
  }
  if (runId !== null) await finishRun(db, runId, stats as unknown as Record<string, unknown>, undefined, now);
  return stats;
}

/** Rebuild author_stats for the given authors at every horizon. */
export async function recomputeStats(db: Db, authorIds: number[], now: Date = new Date()) {
  if (authorIds.length === 0) return;
  const rows = await db
    .select({ authorId: calls.authorId, horizon: outcomes.horizon, result: outcomes.result, directionalReturnPct: outcomes.directionalReturnPct, alphaVsBtcPct: outcomes.alphaVsBtcPct })
    .from(outcomes)
    .innerJoin(calls, eq(calls.id, outcomes.callId))
    .where(and(inArray(calls.authorId, authorIds), eq(outcomes.status, "graded")));

  const totals = await db
    .select({ authorId: calls.authorId, totalCalls: sql<number>`count(*)::int`, totalLikes: sql<number>`coalesce(sum(${posts.likeCount}), 0)::int` })
    .from(calls)
    .innerJoin(posts, eq(posts.id, calls.postId))
    .where(inArray(calls.authorId, authorIds))
    .groupBy(calls.authorId);
  const totalsBy = new Map(totals.map((t) => [t.authorId, t]));

  for (const authorId of authorIds) {
    for (const horizon of HORIZONS) {
      const mine = rows.filter((r) => r.authorId === authorId && r.horizon === horizon.key);
      const record = buildAuthorRecord(mine.map((r) => ({ result: r.result!, directionalReturnPct: r.directionalReturnPct!, alphaVsBtcPct: r.alphaVsBtcPct })));
      const values = {
        authorId,
        horizon: horizon.key,
        graded: record.graded,
        hits: record.hits,
        misses: record.misses,
        flats: record.flats,
        hitRate: record.hitRate,
        wilsonLower: record.wilsonLower,
        wilsonUpper: record.wilsonUpper,
        meanReturnPct: record.meanDirectionalReturnPct,
        meanAlphaPct: record.meanAlphaPct,
        totalCalls: totalsBy.get(authorId)?.totalCalls ?? 0,
        totalLikes: totalsBy.get(authorId)?.totalLikes ?? 0,
        updatedAt: now,
      };
      const { authorId: _a, horizon: _h, ...set } = values;
      await db.insert(authorStats).values(values).onConflictDoUpdate({ target: [authorStats.authorId, authorStats.horizon], set });
    }
  }
}

/* --------------------------------------------------------- price history */

const CLUSTER_SPAN_MS = 6 * HOUR;
const INSERT_BATCH = 500;

export interface PriceWant {
  coinId: string;
  at: Date;
}

/**
 * Make sure a stored price exists near each requested (coin, time), fetching
 * price history for whatever is missing. Wanted times for one coin that fall
 * within six hours of each other share one request.
 *
 * A source that refuses or has no data leaves the price missing: the receipt
 * records what happened, and nothing is guessed.
 */
export async function ensurePrices(db: Db, prices: PriceProvider, wants: PriceWant[], runId: number | null, now: Date = new Date()): Promise<{ calls: number; points: number; failed: number }> {
  const missingByCoin = new Map<string, Date[]>();
  const seen = new Set<string>();
  for (const w of wants) {
    const key = `${w.coinId}:${Math.floor(w.at.getTime() / MINUTE)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (await nearestPrice(db, w.coinId, w.at)) continue;
    missingByCoin.set(w.coinId, [...(missingByCoin.get(w.coinId) ?? []), w.at]);
  }
  if (missingByCoin.has(BTC_ID)) await ensureBenchmarkCoin(db);

  let calls = 0;
  let points = 0;
  let failed = 0;
  for (const [coinId, times] of missingByCoin) {
    const sorted = [...times].sort((a, b) => a.getTime() - b.getTime());
    const pad = pricePadMs(coinId);
    for (let i = 0; i < sorted.length; ) {
      const start = sorted[i]!.getTime();
      let end = start;
      while (i < sorted.length && sorted[i]!.getTime() - start <= CLUSTER_SPAN_MS) end = sorted[i++]!.getTime();
      const from = new Date(start - pad);
      const to = new Date(Math.min(end + pad, now.getTime()));
      if (to.getTime() <= from.getTime()) continue;
      try {
        const history = await prices.historical(coinId, from, to);
        calls++;
        const snaps = history.map((p) => ({ coinId, at: new Date(p.ts), priceUsd: p.priceUsd, runId }));
        for (let j = 0; j < snaps.length; j += INSERT_BATCH) await db.insert(priceSnapshots).values(snaps.slice(j, j + INSERT_BATCH)).onConflictDoNothing();
        points += snaps.length;
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
        failed++;
      }
    }
  }
  return { calls, points, failed };
}

/* ------------------------------------------------------ posts checked by link */

export type CheckStatus = "created" | "existing" | "not_a_call" | "pending_classification" | "unknown_coin" | "no_coin";

export interface CheckResult {
  status: CheckStatus;
  postId: string;
  callId: number | null;
}

export interface IngestInput {
  post: SourcePost;
  /** The coins the post names that CoinGecko confirmed exist, in order. */
  coins: readonly ResolvedCoin[];
  prices: PricesFactory;
  classify?: ClassifyFn;
  now?: Date;
  source?: "link" | "seed";
  /** Run that read the post from X and resolved its coins, so those receipts sit with the rest. */
  runId?: number;
}

/**
 * Record one post read from its X link, and grade it as far as time allows.
 *
 * The post is fetched by our server, so its author, text and exact time are not
 * user-supplied. A post already stored is returned as it is: nothing is refetched
 * or changed. Prices around the post (at it, 1h and 24h before) and at each
 * horizon already passed come from price history, so an old post is graded at
 * once, with the prices it would have been graded on at the time.
 */
export async function ingestPost(db: Db, input: IngestInput): Promise<CheckResult> {
  const { post } = input;
  const now = input.now ?? new Date();
  const result: CheckResult = { status: "created", postId: post.postId, callId: null };
  const nickname = post.handle.toLowerCase();

  if (await findCallState(db, post.postId)) {
    // Keep the author's public profile current; the post itself is never changed.
    await db
      .update(authors)
      .set({ handle: post.handle, displayName: post.displayName, followers: sql`coalesce(${post.followers}, ${authors.followers})`, avatarUrl: sql`coalesce(${post.avatarUrl}, ${authors.avatarUrl})` })
      .where(eq(authors.nickname, nickname));
    const rechecked = await recheckPost(db, { postId: post.postId, prices: input.prices, classify: input.classify, now });
    if (input.runId !== undefined) await finishRun(db, input.runId, { ...rechecked }, undefined, now);
    return rechecked!;
  }
  if (input.coins.length === 0) {
    const named = post.cashtags.length > 0 || post.mintAddresses.length > 0;
    const refused: CheckResult = { ...result, status: named ? "unknown_coin" : "no_coin" };
    if (input.runId !== undefined) await finishRun(db, input.runId, { ...refused }, undefined, now);
    return refused;
  }

  const runId = input.runId ?? (await startRun(db, input.source === "seed" ? "seed" : "ingest", now));
  try {
    await upsertCoins(db, input.coins);
    const [author] = await db
      .insert(authors)
      .values({ nickname, handle: post.handle, displayName: post.displayName, followers: post.followers, avatarUrl: post.avatarUrl })
      .onConflictDoUpdate({
        target: authors.nickname,
        set: { handle: post.handle, displayName: post.displayName, followers: sql`coalesce(excluded.followers, ${authors.followers})`, avatarUrl: sql`coalesce(excluded.avatar_url, ${authors.avatarUrl})` },
      })
      .returning({ id: authors.id });
    const inserted = await db
      .insert(posts)
      .values({ id: post.postId, authorId: author!.id, text: post.text, postTime: post.postTime, likeCount: post.likes, source: input.source ?? "link", readFrom: post.readFrom, timeErrorMs: 0, firstSeenAt: now, firstSeenRunId: runId })
      .onConflictDoNothing()
      .returning({ id: posts.id });
    if (inserted.length === 0) {
      // Someone else checked the same post a moment ago.
      await finishRun(db, runId, { ...result, status: "existing" } as unknown as Record<string, unknown>, undefined, now);
      return { ...result, ...((await findCallState(db, post.postId)) ?? { status: "existing" as const }) };
    }
    await db.insert(postCoins).values(input.coins.map((coin, position) => ({ postId: post.postId, coinId: coin.id, position }))).onConflictDoNothing();

    await classifyPending(db, { classify: input.classify, prices: input.prices(receiptWriter(db, runId)), limit: 1, runId, now, postIds: [post.postId] });
    const state = (await findCallState(db, post.postId)) ?? { status: "pending_classification" as const, callId: null };
    const created: CheckResult = { ...result, ...state, status: state.status === "existing" ? "created" : state.status };

    if (created.callId !== null) await gradeOnce(db, { now, prices: input.prices, callIds: [created.callId], recordRun: false, receiptRunId: runId });
    await finishRun(db, runId, { ...created }, undefined, now);
    return created;
  } catch (e) {
    await finishRun(db, runId, result as unknown as Record<string, unknown>, e instanceof Error ? e.message : String(e), now);
    throw e;
  }
}

/**
 * A post that is already stored, checked again: nothing is read from X or
 * changed. It is only the moment to grade horizons that have come due since
 * (the scheduler runs once a day). Null when the post is not stored.
 */
export async function recheckPost(db: Db, input: { postId: string; prices: PricesFactory; classify?: ClassifyFn; now?: Date }): Promise<CheckResult | null> {
  const now = input.now ?? new Date();
  const first = await findCallState(db, input.postId);
  if (!first) return null;

  const retryReading = first.status === "pending_classification" && input.classify !== undefined;
  const dueGrading = first.callId !== null && (await hasDueHorizon(db, first.callId, now));
  if (!retryReading && !dueGrading) return { postId: input.postId, ...first };

  const runId = await startRun(db, "ingest", now);
  try {
    if (retryReading) {
      // An earlier attempt to read the text or price the coin failed; try again from the stored post.
      await db.update(posts).set({ classStatus: "pending" }).where(eq(posts.id, input.postId));
      await classifyPending(db, { classify: input.classify, prices: input.prices(receiptWriter(db, runId)), limit: 1, runId, now, postIds: [input.postId] });
    }
    const state = (await findCallState(db, input.postId)) ?? first;
    const graded = state.callId === null ? {} : await gradeOnce(db, { now, recordRun: false, callIds: [state.callId], prices: input.prices, receiptRunId: runId });
    const result: CheckResult = { postId: input.postId, ...state };
    await finishRun(db, runId, { ...result, ...graded }, undefined, now);
    return result;
  } catch (e) {
    await finishRun(db, runId, { postId: input.postId }, e instanceof Error ? e.message : String(e), now);
    throw e;
  }
}

/** True when a horizon of this call has passed and has no outcome row yet. */
async function hasDueHorizon(db: Db, callId: number, now: Date): Promise<boolean> {
  const [call] = await db.select({ postTime: calls.postTime }).from(calls).where(eq(calls.id, callId)).limit(1);
  if (!call) return false;
  const done = new Set((await db.select({ horizon: outcomes.horizon }).from(outcomes).where(eq(outcomes.callId, callId))).map((o) => o.horizon));
  return HORIZONS.some((h) => call.postTime.getTime() + h.ms <= now.getTime() && !done.has(h.key));
}

/** What we already know about a post: its call, or why it has none. Null if the post is new. */
export async function findCallState(db: Db, postId: string): Promise<{ status: CheckStatus; callId: number | null } | null> {
  const [row] = await db.select({ classStatus: posts.classStatus, callId: calls.id }).from(posts).leftJoin(calls, eq(calls.postId, posts.id)).where(eq(posts.id, postId)).limit(1);
  if (!row) return null;
  if (row.callId !== null) return { status: "existing", callId: row.callId };
  return { status: row.classStatus === "classified" ? "not_a_call" : "pending_classification", callId: null };
}

/* ------------------------------------------------------------ price now */

export interface CurrentPrice {
  priceUsd: number;
  at: Date;
}

const MAX_CURRENT_COINS = 50;
const CURRENT_PRICE_MAX_AGE_MS = 5 * MINUTE;

/**
 * The latest price of each coin, for "price now" on call pages.
 *
 * A stored snapshot no older than `maxAgeMs` is reused; the rest are fetched and
 * stored, so however many people open a page, a coin costs at most one request
 * per `maxAgeMs`. If the source refuses, the newest stored price is returned
 * with its own time, never a guess.
 */
export async function currentPrices(db: Db, prices: PricesFactory | null, coinIds: string[], opts: { now?: Date; maxAgeMs?: number } = {}): Promise<Map<string, CurrentPrice>> {
  const now = opts.now ?? new Date();
  const maxAgeMs = opts.maxAgeMs ?? CURRENT_PRICE_MAX_AGE_MS;
  const ids = [...new Set(coinIds)].slice(0, MAX_CURRENT_COINS);
  const out = new Map<string, CurrentPrice>();
  if (ids.length === 0) return out;

  const latest = await db
    .select({ coinId: priceSnapshots.coinId, at: sql<Date>`max(${priceSnapshots.at})`.mapWith(priceSnapshots.at) })
    .from(priceSnapshots)
    .where(and(inArray(priceSnapshots.coinId, ids), lte(priceSnapshots.at, now)))
    .groupBy(priceSnapshots.coinId);
  for (const row of latest) {
    const [snap] = await db.select({ priceUsd: priceSnapshots.priceUsd }).from(priceSnapshots).where(and(eq(priceSnapshots.coinId, row.coinId), eq(priceSnapshots.at, row.at))).limit(1);
    if (snap) out.set(row.coinId, { priceUsd: snap.priceUsd, at: row.at });
  }

  const stale = ids.filter((id) => {
    const p = out.get(id);
    return !p || now.getTime() - p.at.getTime() > maxAgeMs;
  });
  if (stale.length === 0 || !prices) return out;

  // One run per fetch, so the snapshots and the receipt share a run id: a call page that
  // later uses one of these prices (e.g. as an exit price) can link the request behind it.
  const runId = await startRun(db, "ingest", now);
  try {
    const fetched = await prices(receiptWriter(db, runId)).latest(stale);
    const rows = [...fetched].map(([coinId, priceUsd]) => ({ coinId, at: now, priceUsd, runId }));
    if (rows.length > 0) await db.insert(priceSnapshots).values(rows).onConflictDoNothing();
    for (const r of rows) out.set(r.coinId, { priceUsd: r.priceUsd, at: r.at });
    await finishRun(db, runId, { prices: rows.length }, undefined, now);
  } catch (e) {
    await finishRun(db, runId, {}, e instanceof Error ? e.message : String(e), now);
    if (!(e instanceof ProviderError)) throw e;
  }
  return out;
}
