import { LEADERBOARD } from "./config";
import type { AuthorRecord, Outcome } from "./types";

/**
 * Wilson score interval for a binomial proportion.
 *
 * Used instead of the raw hit rate for ranking so that a 3-for-3 author does
 * not outrank a 60-for-80 author: the lower bound rewards evidence, not luck.
 */
export function wilsonInterval(
  successes: number,
  trials: number,
  z: number = LEADERBOARD.wilsonZ,
): { lower: number; upper: number } | null {
  if (trials <= 0) return null;
  if (successes < 0 || successes > trials) {
    throw new RangeError(`successes (${successes}) must be within 0..trials (${trials})`);
  }
  const p = successes / trials;
  const z2 = z * z;
  const denom = 1 + z2 / trials;
  const centre = p + z2 / (2 * trials);
  const margin = z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials));
  return {
    lower: Math.max(0, (centre - margin) / denom),
    upper: Math.min(1, (centre + margin) / denom),
  };
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Collapse one author's graded outcomes (all at the same horizon) into a record.
 * Flat outcomes count as graded but are excluded from the hit rate.
 */
export function buildAuthorRecord(outcomes: Pick<Outcome, "result" | "directionalReturnPct" | "alphaVsBtcPct">[]): AuthorRecord {
  let hits = 0;
  let misses = 0;
  let flats = 0;
  for (const o of outcomes) {
    if (o.result === "hit") hits++;
    else if (o.result === "miss") misses++;
    else flats++;
  }
  const decided = hits + misses;
  const interval = wilsonInterval(hits, decided);
  return {
    graded: outcomes.length,
    hits,
    misses,
    flats,
    hitRate: decided > 0 ? hits / decided : null,
    wilsonLower: interval?.lower ?? null,
    wilsonUpper: interval?.upper ?? null,
    meanDirectionalReturnPct: mean(outcomes.map((o) => o.directionalReturnPct)),
    meanAlphaPct: mean(outcomes.flatMap((o) => (o.alphaVsBtcPct === null ? [] : [o.alphaVsBtcPct]))),
  };
}

export const EMPTY_RECORD: AuthorRecord = buildAuthorRecord([]);

/** True when the author has enough decided calls to be ranked. */
export function isRanked(record: AuthorRecord): boolean {
  return record.hits + record.misses >= LEADERBOARD.minGradedCalls;
}
