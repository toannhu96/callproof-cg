import { HORIZONS } from "@tr/core";
import type { Db } from "./client";
import { createCallForPost, finishRun, gradeOnce, startRun } from "./pipeline";
import { setMeta } from "./queries";
import { apiReceipts, authors, coins, postCoins, posts, priceSnapshots } from "./schema";

/**
 * Synthetic data for local development and UI work only.
 *
 * Prices are random walks and authors are invented, so nothing here says
 * anything about real people or markets. The database is flagged
 * `data_mode = demo` and every page shows a banner while that flag is set.
 * The rows still go through the real call-creation and grading code.
 */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMO_COINS = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin", price: 63000, vol: 0.004 },
  { id: "ethereum", symbol: "ETH", name: "Ethereum", price: 1650, vol: 0.006 },
  { id: "solana", symbol: "SOL", name: "Solana", price: 69, vol: 0.009 },
  { id: "binancecoin", symbol: "BNB", name: "BNB", price: 540, vol: 0.005 },
  { id: "ripple", symbol: "XRP", name: "XRP", price: 0.92, vol: 0.008 },
  { id: "dogecoin", symbol: "DOGE", name: "Dogecoin", price: 0.054, vol: 0.012 },
  { id: "chainlink", symbol: "LINK", name: "Chainlink", price: 8.5, vol: 0.009 },
  { id: "cardano", symbol: "ADA", name: "Cardano", price: 0.14, vol: 0.009 },
];

const NAMES = ["demo_atlas", "demo_birch", "demo_cobalt", "demo_delta", "demo_ember", "demo_fjord", "demo_garnet", "demo_harbor", "demo_iris", "demo_juniper", "demo_kestrel", "demo_lumen", "demo_marlow", "demo_nimbus", "demo_onyx", "demo_pivot", "demo_quartz", "demo_rowan", "demo_sable", "demo_tundra", "demo_umber", "demo_vesper", "demo_willow", "demo_yarrow"];

const TEMPLATES = {
  bullish: ["$SYM looks ready to break out. Targeting TARGET within the week.", "Accumulating $SYM here. Structure is clean and funding is flat.", "$SYM reclaimed the range high. Expecting continuation to TARGET.", "Still long $SYM. Dips are for buying."],
  bearish: ["$SYM is losing momentum. Expecting a move down to TARGET.", "Taking profit on $SYM. This level has rejected three times.", "$SYM breakdown confirmed. TARGET is next if support fails.", "Not touching $SYM until it resets lower."],
};

const STEP_MS = 15 * 60_000;

export async function seedDemo(db: Db, opts: { days?: number; now?: Date; seed?: number } = {}) {
  const days = opts.days ?? 14;
  const end = new Date(Math.floor((opts.now ?? new Date()).getTime() / STEP_MS) * STEP_MS);
  const start = new Date(end.getTime() - days * 86_400_000);
  const rand = rng(opts.seed ?? 20261124);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

  const runId = await startRun(db, "seed", start);
  await setMeta(db, "data_mode", "demo");
  await db.insert(coins).values(DEMO_COINS.map(({ id, symbol, name }) => ({ id, symbol, name, source: "coingecko" as const, coingeckoId: id }))).onConflictDoNothing();

  // Price paths.
  const steps = Math.floor((end.getTime() - start.getTime()) / STEP_MS);
  const paths = new Map<string, number[]>();
  const rows: { coinId: string; at: Date; priceUsd: number; runId: number }[] = [];
  for (const coin of DEMO_COINS) {
    let price = coin.price;
    const path: number[] = [];
    for (let i = 0; i <= steps; i++) {
      price *= Math.exp(gauss() * coin.vol);
      path.push(price);
      rows.push({ coinId: coin.id, at: new Date(start.getTime() + i * STEP_MS), priceUsd: price, runId });
    }
    paths.set(coin.id, path);
  }
  for (let i = 0; i < rows.length; i += 1000) await db.insert(priceSnapshots).values(rows.slice(i, i + 1000)).onConflictDoNothing();

  // One receipt so the receipt UI has something to render; flagged as demo in its params.
  await db.insert(apiReceipts).values({
    runId,
    provider: "coingecko",
    endpoint: "/simple/price",
    params: { ids: DEMO_COINS.map((c) => c.id).join(","), vs_currencies: "usd", demo: "true" },
    httpStatus: 200,
    errorCode: null,
    bodySha256: "0".repeat(64),
    elapsedMs: 0,
    attempts: 1,
    fetchedAt: start,
  });

  // Authors with a hidden skill (probability of calling the next 24h correctly) and a popularity unrelated to it.
  const authorRows = await db
    .insert(authors)
    .values(NAMES.map((nickname) => ({ nickname, handle: nickname, firstSeenAt: start })))
    .onConflictDoNothing()
    .returning({ id: authors.id, nickname: authors.nickname });
  const profiles = authorRows.map((a) => ({ ...a, skill: 0.3 + rand() * 0.42, activity: 0.6 + rand() * 3.2, likes: Math.round(5 + rand() ** 2 * 900) }));

  // Process one day at a time so each verdict only sees outcomes that existed when the post was made.
  const horizonSteps = HORIZONS.find((h) => h.key === "24h")!.ms / STEP_MS;
  let postSeq = 0;
  let created = 0;
  for (let day = 1; day <= days; day++) {
    const dayStartStep = (day - 1) * (86_400_000 / STEP_MS);
    for (const author of profiles) {
      const n = Math.floor(author.activity + rand());
      for (let k = 0; k < n; k++) {
        const step = dayStartStep + 1 + Math.floor(rand() * (86_400_000 / STEP_MS - 2));
        if (step >= steps) continue;
        const coin = DEMO_COINS[Math.floor(rand() * DEMO_COINS.length)]!;
        const path = paths.get(coin.id)!;
        const future = path[Math.min(steps, step + horizonSteps)]!;
        const up = future >= path[step]!;
        const correct = rand() < author.skill;
        const direction = (up === correct ? "bullish" : "bearish") as "bullish" | "bearish";
        const target = (path[step]! * (direction === "bullish" ? 1.08 : 0.92)).toPrecision(3);
        const specific = rand() < 0.6;
        const template = TEMPLATES[direction][Math.floor(rand() * 4)]!;
        const text = template.replace("$SYM", `$${coin.symbol}`).replace("TARGET", specific ? `$${target}` : "lower levels".replace("lower", direction === "bullish" ? "higher" : "lower"));
        const postTime = new Date(start.getTime() + step * STEP_MS + Math.floor(rand() * 600_000));
        const id = `demo-${++postSeq}`;
        await db.insert(posts).values({
          id,
          authorId: author.id,
          text,
          postTime,
          likeCount: Math.max(0, Math.round(author.likes * (0.3 + rand()))),
          source: "demo",
          firstSeenRunId: runId,
          classStatus: "classified",
          callProbability: 0.9,
          newsProbability: 0.05,
          specificity: specific ? 2 : 1,
        });
        await db.insert(postCoins).values({ postId: id, coinId: coin.id, position: 0 });
        const callId = await createCallForPost(db, { postId: id, authorId: author.id, coinId: coin.id, postTime, direction, directionSource: "demo", specificity: specific ? 2 : 1 });
        if (callId !== null) created++;
      }
    }
    await gradeOnce(db, { now: new Date(start.getTime() + day * 86_400_000), recordRun: false });
  }
  await gradeOnce(db, { now: end, recordRun: false });
  await finishRun(db, runId, { demo: true, authors: profiles.length, calls: created, days }, undefined, end);
  return { authors: profiles.length, calls: created, days };
}
