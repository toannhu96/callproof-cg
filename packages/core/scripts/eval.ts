/**
 * Score the classifier against hand-labelled posts and suggest thresholds.
 *
 *   ANTHROPIC_API_KEY=... pnpm eval
 *
 * Input: eval/labels.jsonl, one JSON object per line:
 *   {"text": "...", "candidateSymbols": ["BTC"], "isCall": true, "direction": "bullish"}
 * `direction` is "bullish" | "bearish" | null and is only scored when isCall is true.
 *
 * Label real posts by hand before trusting any accuracy figure; the thresholds
 * in src/config.ts are provisional until this has been run on ~150 of them.
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyPost, CLASSIFIER, type Direction } from "../src";

interface Label {
  text: string;
  candidateSymbols: string[];
  isCall: boolean;
  direction: Direction | null;
}

const key = process.env.ANTHROPIC_API_KEY;
if (!key) {
  console.error("Set ANTHROPIC_API_KEY first. Nothing was called.");
  process.exit(1);
}

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../eval/labels.jsonl");
const labels: Label[] = (await readFile(file, "utf8").catch(() => ""))
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("//"))
  .map((l) => JSON.parse(l));

if (labels.length === 0) {
  console.error(`No labelled posts in ${file}. See eval/README.md.`);
  process.exit(1);
}

const rows: { label: Label; p: number | null; news: number | null; direction: Direction | null }[] = [];
for (const label of labels) {
  const c = await classifyPost({ text: label.text, candidateSymbols: label.candidateSymbols }, { apiKey: key });
  rows.push({ label, p: c.callProbability, news: c.newsRepostProbability, direction: c.direction });
}

const scored = rows.filter((r) => r.p !== null);
console.log(`Labelled: ${labels.length}. Classified: ${scored.length}. Unclassified (refused or failed): ${rows.length - scored.length}.`);

const at = (threshold: number) => {
  let tp = 0, fp = 0, fn = 0;
  for (const r of scored) {
    const predicted = r.p! >= threshold && (r.news ?? 0) <= CLASSIFIER.maxNewsRepostProbability;
    if (predicted && r.label.isCall) tp++;
    else if (predicted) fp++;
    else if (r.label.isCall) fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 = precision && recall ? (2 * precision * recall) / (precision + recall) : null;
  return { threshold, precision, recall, f1, tp, fp, fn };
};

const table = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map(at);
console.table(table.map((t) => ({ ...t, precision: t.precision?.toFixed(3), recall: t.recall?.toFixed(3), f1: t.f1?.toFixed(3) })));
const best = [...table].sort((a, b) => (b.f1 ?? -1) - (a.f1 ?? -1))[0]!;
console.log(`Current minCallProbability: ${CLASSIFIER.minCallProbability}. Best F1 on this sample: ${best.threshold} (n=${scored.length}; a small sample makes this uncertain).`);

const calls = scored.filter((r) => r.label.isCall && r.label.direction);
const right = calls.filter((r) => r.direction === r.label.direction).length;
console.log(`Direction accuracy on labelled calls: ${calls.length ? `${right}/${calls.length}` : "no labelled calls"}.`);
