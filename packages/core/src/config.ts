/**
 * Every tunable number lives here so the methodology page, the tests and the
 * pipeline all read the same values.
 */

export const HORIZONS = [
  { key: "1h", ms: 60 * 60 * 1000 },
  { key: "24h", ms: 24 * 60 * 60 * 1000 },
  { key: "7d", ms: 7 * 24 * 60 * 60 * 1000 },
] as const;

export type HorizonKey = (typeof HORIZONS)[number]["key"];

/** Horizon used for headline hit rates and the leaderboard. */
export const PRIMARY_HORIZON: HorizonKey = "24h";

export const GRADING = {
  /**
   * Default window in which a price snapshot may stand in for "the price at
   * time T". Each price source sets its own (see PRICING). Outside it the
   * outcome is recorded as missing, never guessed.
   */
  snapshotToleranceMs: 20 * 60 * 1000,
  /** Moves smaller than this are noise: neither a hit nor a miss. */
  flatBandPct: 0.25,
} as const;

/**
 * Price sources differ in how fine their history is.
 *
 * coingecko: listed coins. Past prices are hourly on the Analyst plan (daily for
 * dates more than 90 days back, which then mostly fall outside the tolerance and
 * grade as missing), so a stored point may be up to ~30 minutes from the wanted time. That uncertainty is passed
 * to `horizonAllowed`, which is why the 1-hour horizon is skipped for these coins.
 *
 * onchain: Solana tokens priced from their most liquid pool. One-minute candles,
 * with quiet minutes filled from the previous close, so every horizon is graded.
 */
export const PRICING = {
  coingecko: { toleranceMs: 35 * 60 * 1000, timeErrorMs: 30 * 60 * 1000, padMs: 65 * 60 * 1000 },
  onchain: { toleranceMs: 3 * 60 * 1000, timeErrorMs: 60 * 1000, padMs: 5 * 60 * 1000 },
} as const;

export const CLASSIFIER = {
  model: "claude-haiku-5-5",
  /** At most this many coin candidates are shown to the model. */
  maxCandidates: 5,
  /**
   * Provisional thresholds. They must be re-fitted with `pnpm eval` against
   * the hand-labelled set in /eval before any accuracy claim is published.
   */
  minCallProbability: 0.6,
  maxNewsRepostProbability: 0.5,
  minDirectionConfidence: 0.55,
} as const;

export const LEADERBOARD = {
  /** Authors with fewer graded calls are listed but not ranked. */
  minGradedCalls: 10,
  /** z for a 95% Wilson interval. */
  wilsonZ: 1.96,
} as const;

export const VERDICT = {
  /** Author must have at least this many graded calls to earn FOLLOW or FADE. */
  minRecord: 10,
  /** Wilson lower bound above which a record counts as good. */
  followLowerBound: 0.55,
  /** Wilson upper bound below which a record counts as reliably wrong. */
  fadeUpperBound: 0.4,
  /** A call made after the price already ran this far in its direction is late. */
  lateDriftPct24h: 12,
  lateDriftPct1h: 5,
} as const;

