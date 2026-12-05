import { GRADING, type HorizonKey } from "./config";
import type { Direction, Outcome, OutcomeResult, PricePoint } from "./types";

export function pctChange(from: number, to: number): number {
  if (!(from > 0) || !Number.isFinite(to)) {
    throw new RangeError(`cannot compute a change from ${from} to ${to}`);
  }
  return ((to - from) / from) * 100;
}

/**
 * The snapshot closest to `ts`, or null when none falls inside the tolerance.
 * `points` must be sorted by ascending ts.
 *
 * Returning null is deliberate: a missing price is reported as missing rather
 * than replaced by a distant one.
 */
export function priceAt(
  points: readonly PricePoint[],
  ts: number,
  toleranceMs: number = GRADING.snapshotToleranceMs,
): PricePoint | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.ts < ts) lo = mid + 1;
    else hi = mid;
  }
  const after = points[lo]!;
  const before = lo > 0 ? points[lo - 1]! : null;
  const best = before && Math.abs(before.ts - ts) <= Math.abs(after.ts - ts) ? before : after;
  return Math.abs(best.ts - ts) <= toleranceMs ? best : null;
}

export function classifyResult(directionalReturnPct: number, flatBandPct: number = GRADING.flatBandPct): OutcomeResult {
  if (Math.abs(directionalReturnPct) < flatBandPct) return "flat";
  return directionalReturnPct > 0 ? "hit" : "miss";
}

export interface GradeArgs {
  horizon: HorizonKey;
  direction: Direction;
  entryPrice: number;
  exitPrice: number;
  /** BTC over the same window, for alpha. Omit when the coin is BTC or unknown. */
  btcEntryPrice?: number | null;
  btcExitPrice?: number | null;
}

/**
 * Grade one call at one horizon.
 *
 * directional return = the coin's move, sign-flipped for bearish calls.
 * alpha = directional return minus the return of taking the same stance on BTC,
 * so a bullish alt call in a rising market is not credited for the market.
 */
export function gradeCall(args: GradeArgs): Outcome {
  const sign = args.direction === "bullish" ? 1 : -1;
  const rawReturnPct = pctChange(args.entryPrice, args.exitPrice);
  const directionalReturnPct = sign * rawReturnPct;
  const hasBtc = args.btcEntryPrice != null && args.btcExitPrice != null;
  const alphaVsBtcPct = hasBtc ? directionalReturnPct - sign * pctChange(args.btcEntryPrice!, args.btcExitPrice!) : null;
  return {
    horizon: args.horizon,
    entryPrice: args.entryPrice,
    exitPrice: args.exitPrice,
    rawReturnPct,
    directionalReturnPct,
    alphaVsBtcPct,
    result: classifyResult(directionalReturnPct),
  };
}

/**
 * A horizon is graded only if the post-time uncertainty is small next to it:
 * at most a quarter of the horizon. Posts read from a link have an exact time
 * (error 0), so every horizon applies. Older posts collected from the page's
 * relative age ("3h", "Nov 17") carry an error and may skip the short horizons.
 */
export function horizonAllowed(horizonMs: number, timeErrorMs: number): boolean {
  return timeErrorMs <= horizonMs / 4;
}
