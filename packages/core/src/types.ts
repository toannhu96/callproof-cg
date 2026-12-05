import type { HorizonKey } from "./config";

export type Direction = "bullish" | "bearish";

export type DirectionSource = "classifier" | "demo";

export type VerdictLabel = "FOLLOW" | "SKIP" | "FADE" | "NO_RECORD";

export type OutcomeResult = "hit" | "miss" | "flat";

export interface PricePoint {
  /** Unix ms. */
  ts: number;
  priceUsd: number;
}

export interface Outcome {
  horizon: HorizonKey;
  entryPrice: number;
  exitPrice: number;
  /** Raw percentage move of the coin over the window. */
  rawReturnPct: number;
  /** Positive when the call's direction was right. */
  directionalReturnPct: number;
  /** Directional return minus what the same stance on BTC would have made. */
  alphaVsBtcPct: number | null;
  result: OutcomeResult;
}

export interface AuthorRecord {
  graded: number;
  hits: number;
  misses: number;
  flats: number;
  /** Hits / (hits + misses); null until there is at least one decided call. */
  hitRate: number | null;
  wilsonLower: number | null;
  wilsonUpper: number | null;
  meanDirectionalReturnPct: number | null;
  meanAlphaPct: number | null;
}

export interface VerdictInputs {
  record: AuthorRecord;
  direction: Direction;
  /** Coin move in the 1h / 24h before the post; null when unknown. */
  drift1hPct: number | null;
  drift24hPct: number | null;
  /** 0..3 score from the classifier; null when unclassified. */
  specificity: number | null;
}

export interface Verdict {
  label: VerdictLabel;
  /** Machine-readable reasons, in the order the rules fired. */
  reasons: VerdictReason[];
  inputs: VerdictInputs;
}

export type VerdictReason =
  | "no_record"
  | "thin_record"
  | "strong_record"
  | "weak_record"
  | "reliably_wrong"
  | "late_call"
  | "vague_call"
  | "mixed_record";
