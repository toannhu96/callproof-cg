import { VERDICT } from "./config";
import type { Verdict, VerdictInputs, VerdictReason } from "./types";

/**
 * Deterministic rule engine. No model output decides the label: the classifier
 * only supplies `specificity`, and every other input is arithmetic on CMC data.
 *
 * Rules, in order:
 *  1. No decided calls on record            -> NO_RECORD
 *  2. Fewer than `minRecord` decided calls  -> SKIP (thin_record)
 *  3. Wilson upper bound below fade line    -> FADE (reliably_wrong)
 *  4. Price already ran in the call's direction -> SKIP (late_call)
 *  5. Wilson lower bound above follow line  -> FOLLOW, unless the call is vague
 *  6. Otherwise                             -> SKIP (mixed_record / weak_record)
 */
export function decideVerdict(inputs: VerdictInputs): Verdict {
  const { record } = inputs;
  const decided = record.hits + record.misses;
  const reasons: VerdictReason[] = [];

  if (decided === 0) {
    return { label: "NO_RECORD", reasons: ["no_record"], inputs };
  }
  if (decided < VERDICT.minRecord) {
    return { label: "SKIP", reasons: ["thin_record"], inputs };
  }

  if (record.wilsonUpper !== null && record.wilsonUpper < VERDICT.fadeUpperBound) {
    return { label: "FADE", reasons: ["reliably_wrong"], inputs };
  }

  const sign = inputs.direction === "bullish" ? 1 : -1;
  const ran24h = inputs.drift24hPct !== null && sign * inputs.drift24hPct >= VERDICT.lateDriftPct24h;
  const ran1h = inputs.drift1hPct !== null && sign * inputs.drift1hPct >= VERDICT.lateDriftPct1h;
  if (ran24h || ran1h) reasons.push("late_call");

  const strong = record.wilsonLower !== null && record.wilsonLower >= VERDICT.followLowerBound;
  if (strong) reasons.push("strong_record");

  const vague = inputs.specificity !== null && inputs.specificity < 1;
  if (vague) reasons.push("vague_call");

  if (strong && !reasons.includes("late_call") && !vague) {
    return { label: "FOLLOW", reasons, inputs };
  }
  if (!strong) {
    reasons.push(record.hitRate !== null && record.hitRate < 0.5 ? "weak_record" : "mixed_record");
  }
  return { label: "SKIP", reasons, inputs };
}

export const REASON_TEXT: Record<VerdictReason, string> = {
  no_record: "No graded calls from this author yet.",
  thin_record: `Fewer than ${VERDICT.minRecord} graded calls: too few to judge.`,
  strong_record: "Track record is reliably better than a coin flip.",
  weak_record: "More misses than hits so far.",
  reliably_wrong: "Track record is reliably worse than a coin flip.",
  late_call: "The price had already moved hard in this direction before the post.",
  vague_call: "The post gives no target or timeframe.",
  mixed_record: "Track record is not clearly better than a coin flip.",
};
