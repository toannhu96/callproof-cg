import { describe, expect, it } from "vitest";
import { buildAuthorRecord, classifyResult, decideVerdict, EMPTY_RECORD, gradeCall, horizonAllowed, isRanked, priceAt, wilsonInterval, type AuthorRecord, type Outcome } from "../src";

const outcome = (result: Outcome["result"], ret = 1, alpha: number | null = 0.5) => ({ result, directionalReturnPct: ret, alphaVsBtcPct: alpha });
const recordOf = (hits: number, misses: number): AuthorRecord =>
  buildAuthorRecord([...Array(hits).fill(outcome("hit", 2)), ...Array(misses).fill(outcome("miss", -2))]);

describe("wilsonInterval", () => {
  it("matches a hand-checked value (8 of 10, z=1.96)", () => {
    const w = wilsonInterval(8, 10)!;
    expect(w.lower).toBeCloseTo(0.4902, 3);
    expect(w.upper).toBeCloseTo(0.9433, 3);
  });
  it("ranks 60/80 above 3/3", () => {
    expect(wilsonInterval(60, 80)!.lower).toBeGreaterThan(wilsonInterval(3, 3)!.lower);
  });
  it("returns null with no trials and rejects impossible counts", () => {
    expect(wilsonInterval(0, 0)).toBeNull();
    expect(() => wilsonInterval(5, 3)).toThrow(RangeError);
  });
  it("stays within 0..1 at the extremes", () => {
    expect(wilsonInterval(0, 50)!.lower).toBe(0);
    expect(wilsonInterval(50, 50)!.upper).toBe(1);
  });
});

describe("buildAuthorRecord", () => {
  it("excludes flat outcomes from the hit rate but counts them as graded", () => {
    const r = buildAuthorRecord([outcome("hit"), outcome("hit"), outcome("miss"), outcome("flat", 0.1)]);
    expect(r).toMatchObject({ graded: 4, hits: 2, misses: 1, flats: 1 });
    expect(r.hitRate).toBeCloseTo(2 / 3);
  });
  it("ignores missing alpha when averaging", () => {
    const r = buildAuthorRecord([outcome("hit", 4, 2), outcome("hit", 2, null)]);
    expect(r.meanAlphaPct).toBe(2);
    expect(r.meanDirectionalReturnPct).toBe(3);
  });
  it("has null rates when empty and is unranked below the minimum", () => {
    expect(EMPTY_RECORD.hitRate).toBeNull();
    expect(isRanked(recordOf(5, 4))).toBe(false);
    expect(isRanked(recordOf(6, 4))).toBe(true);
  });
});

describe("priceAt", () => {
  const pts = [0, 5, 10, 15].map((m) => ({ ts: m * 60_000, priceUsd: 100 + m }));
  it("picks the nearest snapshot", () => {
    expect(priceAt(pts, 6 * 60_000)!.priceUsd).toBe(105);
    expect(priceAt(pts, 8 * 60_000)!.priceUsd).toBe(110);
  });
  it("returns null outside the tolerance instead of a distant price", () => {
    expect(priceAt(pts, 60 * 60_000)).toBeNull();
    expect(priceAt([], 0)).toBeNull();
  });
});

describe("gradeCall", () => {
  it("credits a bearish call when the price falls", () => {
    const o = gradeCall({ horizon: "24h", direction: "bearish", entryPrice: 100, exitPrice: 90 });
    expect(o.rawReturnPct).toBeCloseTo(-10);
    expect(o.directionalReturnPct).toBeCloseTo(10);
    expect(o.result).toBe("hit");
    expect(o.alphaVsBtcPct).toBeNull();
  });
  it("subtracts the market: a bullish alt call that only matched BTC has no alpha", () => {
    const o = gradeCall({ horizon: "24h", direction: "bullish", entryPrice: 1, exitPrice: 1.05, btcEntryPrice: 60000, btcExitPrice: 63000 });
    expect(o.directionalReturnPct).toBeCloseTo(5);
    expect(o.alphaVsBtcPct).toBeCloseTo(0);
  });
  it("gives a bearish call positive alpha when the coin fell more than BTC", () => {
    const o = gradeCall({ horizon: "24h", direction: "bearish", entryPrice: 100, exitPrice: 90, btcEntryPrice: 100, btcExitPrice: 97 });
    expect(o.alphaVsBtcPct).toBeCloseTo(7);
  });
  it("treats tiny moves as flat and rejects a zero entry price", () => {
    expect(classifyResult(0.1)).toBe("flat");
    expect(classifyResult(-0.3)).toBe("miss");
    expect(() => gradeCall({ horizon: "1h", direction: "bullish", entryPrice: 0, exitPrice: 1 })).toThrow(RangeError);
  });
});

describe("decideVerdict", () => {
  const base = { direction: "bullish" as const, drift1hPct: 0, drift24hPct: 0, specificity: 2 };
  it("says NO_RECORD with nothing graded and SKIP on a thin record", () => {
    expect(decideVerdict({ ...base, record: EMPTY_RECORD }).label).toBe("NO_RECORD");
    const thin = decideVerdict({ ...base, record: recordOf(4, 0) });
    expect(thin).toMatchObject({ label: "SKIP", reasons: ["thin_record"] });
  });
  it("FOLLOWs a reliably good author", () => {
    expect(decideVerdict({ ...base, record: recordOf(40, 10) }).label).toBe("FOLLOW");
  });
  it("FADEs a reliably wrong author", () => {
    expect(decideVerdict({ ...base, record: recordOf(5, 35) })).toMatchObject({ label: "FADE", reasons: ["reliably_wrong"] });
  });
  it("downgrades a good author's late call to SKIP", () => {
    const v = decideVerdict({ ...base, record: recordOf(40, 10), drift24hPct: 20 });
    expect(v.label).toBe("SKIP");
    expect(v.reasons).toContain("late_call");
  });
  it("does not call a bearish post late because the price rose", () => {
    const v = decideVerdict({ ...base, direction: "bearish", record: recordOf(40, 10), drift24hPct: 20 });
    expect(v.label).toBe("FOLLOW");
  });
  it("SKIPs a good author's vague post and a coin-flip record", () => {
    expect(decideVerdict({ ...base, record: recordOf(40, 10), specificity: 0.4 }).reasons).toContain("vague_call");
    expect(decideVerdict({ ...base, record: recordOf(26, 24) })).toMatchObject({ label: "SKIP", reasons: ["mixed_record"] });
  });
  it("still decides when drift and specificity are unknown", () => {
    expect(decideVerdict({ direction: "bullish", drift1hPct: null, drift24hPct: null, specificity: null, record: recordOf(40, 10) }).label).toBe("FOLLOW");
  });
});

describe("horizonAllowed", () => {
  const HOUR = 3_600_000;
  it("grades every horizon when the time is exact", () => {
    expect(horizonAllowed(HOUR, 0)).toBe(true);
  });
  it("skips the 1-hour horizon for hourly prices and keeps the longer ones", () => {
    const hourlyError = 30 * 60_000;
    expect(horizonAllowed(HOUR, hourlyError)).toBe(false);
    expect(horizonAllowed(24 * HOUR, hourlyError)).toBe(true);
  });
});
