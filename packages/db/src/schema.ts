import { doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const authors = pgTable("authors", {
  id: serial("id").primaryKey(),
  /** The key authors are matched on: the X username, lower-cased. */
  nickname: text("nickname").notNull().unique(),
  /** The X username in the author's own casing, without the @. */
  handle: text("handle").unique(),
  /** The name shown beside the handle on X. */
  displayName: text("display_name"),
  /** Follower count on X when one of the author's posts was last read through the X API; null otherwise. */
  followers: integer("followers"),
  avatarUrl: text("avatar_url"),
  firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
});

export const coins = pgTable("coins", {
  /** "bitcoin" for a coin listed on CoinGecko, "solana:<mint>" for a Solana token. */
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull(),
  name: text("name"),
  /** coingecko = priced from the coin's market chart; onchain = priced from its most liquid pool. */
  source: text("source").$type<"coingecko" | "onchain">().notNull(),
  /** Mint address, for Solana tokens. */
  address: text("address"),
  /** CoinGecko coin id, when the coin is listed there. */
  coingeckoId: text("coingecko_id"),
  imageUrl: text("image_url"),
});

export const posts = pgTable(
  "posts",
  {
    id: text("id").primaryKey(),
    authorId: integer("author_id").notNull().references(() => authors.id),
    text: text("text").notNull(),
    postTime: ts("post_time").notNull(),
    likeCount: integer("like_count").notNull().default(0),
    /** link = someone pasted the post's link; seed = loaded by the seed script; demo = synthetic. */
    source: text("source").$type<"link" | "seed" | "demo">().notNull().default("link"),
    /** Which X endpoint the post was read from. */
    readFrom: text("read_from").$type<"syndication" | "oembed" | "api">(),
    /** Half-width of the window the true post time lies in; 0 for X posts, whose time is exact. */
    timeErrorMs: integer("time_error_ms").notNull().default(0),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    /** Run that first read this post; links the post to the receipts of reading, resolving and classifying it. */
    firstSeenRunId: integer("first_seen_run_id"),
    /** pending until the classifier has run; unclassified when it refused or failed. */
    classStatus: text("class_status").$type<"pending" | "classified" | "unclassified">().notNull().default("pending"),
    callProbability: doublePrecision("call_probability"),
    newsProbability: doublePrecision("news_probability"),
    directionConfidence: doublePrecision("direction_confidence"),
    specificity: doublePrecision("specificity"),
  },
  (t) => [index("posts_post_time_idx").on(t.postTime), index("posts_author_idx").on(t.authorId), index("posts_class_status_idx").on(t.classStatus)],
);

export const postCoins = pgTable(
  "post_coins",
  {
    postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    coinId: text("coin_id").notNull().references(() => coins.id),
    /** Order in which the post names the coins. */
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.postId, t.coinId] })],
);

export const calls = pgTable(
  "calls",
  {
    id: serial("id").primaryKey(),
    postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    coinId: text("coin_id").notNull().references(() => coins.id),
    authorId: integer("author_id").notNull().references(() => authors.id),
    direction: text("direction").$type<"bullish" | "bearish">().notNull(),
    directionSource: text("direction_source").$type<"classifier" | "demo">().notNull(),
    postTime: ts("post_time").notNull(),
    /** Null when no snapshot was close enough to the post time. */
    entryPrice: doublePrecision("entry_price"),
    entryPriceAt: ts("entry_price_at"),
    btcEntryPrice: doublePrecision("btc_entry_price"),
    drift1hPct: doublePrecision("drift_1h_pct"),
    drift24hPct: doublePrecision("drift_24h_pct"),
  },
  (t) => [uniqueIndex("calls_post_coin_uq").on(t.postId, t.coinId), index("calls_author_idx").on(t.authorId), index("calls_post_time_idx").on(t.postTime)],
);

export const outcomes = pgTable(
  "outcomes",
  {
    callId: integer("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    horizon: text("horizon").$type<"1h" | "24h" | "7d">().notNull(),
    /**
     * missing = the window closed but no price was close enough; never treated as zero.
     * skipped = the post time is too uncertain for this horizon (see horizonAllowed).
     */
    status: text("status").$type<"graded" | "missing" | "skipped">().notNull(),
    exitPrice: doublePrecision("exit_price"),
    exitPriceAt: ts("exit_price_at"),
    rawReturnPct: doublePrecision("raw_return_pct"),
    directionalReturnPct: doublePrecision("directional_return_pct"),
    alphaVsBtcPct: doublePrecision("alpha_vs_btc_pct"),
    result: text("result").$type<"hit" | "miss" | "flat">(),
    gradedAt: ts("graded_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.callId, t.horizon] }), index("outcomes_call_idx").on(t.callId)],
);

export const priceSnapshots = pgTable(
  "price_snapshots",
  {
    coinId: text("coin_id").notNull().references(() => coins.id),
    at: ts("at").notNull(),
    priceUsd: doublePrecision("price_usd").notNull(),
    runId: integer("run_id"),
  },
  (t) => [primaryKey({ columns: [t.coinId, t.at] })],
);

export const authorStats = pgTable(
  "author_stats",
  {
    authorId: integer("author_id").notNull().references(() => authors.id, { onDelete: "cascade" }),
    horizon: text("horizon").$type<"1h" | "24h" | "7d">().notNull(),
    graded: integer("graded").notNull(),
    hits: integer("hits").notNull(),
    misses: integer("misses").notNull(),
    flats: integer("flats").notNull(),
    hitRate: doublePrecision("hit_rate"),
    wilsonLower: doublePrecision("wilson_lower"),
    wilsonUpper: doublePrecision("wilson_upper"),
    meanReturnPct: doublePrecision("mean_return_pct"),
    meanAlphaPct: doublePrecision("mean_alpha_pct"),
    totalCalls: integer("total_calls").notNull().default(0),
    totalLikes: integer("total_likes").notNull().default(0),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.authorId, t.horizon] })],
);

export const verdicts = pgTable("verdicts", {
  callId: integer("call_id").primaryKey().references(() => calls.id, { onDelete: "cascade" }),
  label: text("label").$type<"FOLLOW" | "SKIP" | "FADE" | "NO_RECORD">().notNull(),
  reasons: jsonb("reasons").$type<string[]>().notNull(),
  /** The exact inputs the rule engine saw, so the verdict can be re-derived. */
  inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const runs = pgTable("runs", {
  id: serial("id").primaryKey(),
  kind: text("kind").$type<"grade" | "seed" | "ingest">().notNull(),
  startedAt: ts("started_at").notNull().defaultNow(),
  finishedAt: ts("finished_at"),
  stats: jsonb("stats").$type<Record<string, unknown>>(),
  error: text("error"),
});

export const apiReceipts = pgTable(
  "api_receipts",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id").references(() => runs.id, { onDelete: "set null" }),
    provider: text("provider").$type<"coingecko" | "x" | "anthropic">().notNull(),
    endpoint: text("endpoint").notNull(),
    params: jsonb("params").$type<Record<string, string>>().notNull(),
    httpStatus: integer("http_status").notNull(),
    errorCode: text("error_code"),
    bodySha256: text("body_sha256").notNull(),
    elapsedMs: integer("elapsed_ms").notNull(),
    attempts: integer("attempts").notNull(),
    fetchedAt: ts("fetched_at").notNull(),
  },
  (t) => [index("api_receipts_fetched_idx").on(t.fetchedAt), index("api_receipts_endpoint_idx").on(t.endpoint)],
);

/**
 * A call's fingerprint written to Solana as a memo, signed by whoever chose to
 * stamp it. Stored only after the transaction was read back from the chain.
 */
export const proofs = pgTable(
  "proofs",
  {
    id: serial("id").primaryKey(),
    callId: integer("call_id").notNull().references(() => calls.id, { onDelete: "cascade" }),
    /** SHA-256 of the call's proof payload; the memo holds the same value. */
    hash: text("hash").notNull(),
    signature: text("signature").notNull().unique(),
    signer: text("signer").notNull(),
    cluster: text("cluster").$type<"mainnet-beta" | "devnet">().notNull(),
    slot: integer("slot"),
    blockTime: ts("block_time"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("proofs_call_idx").on(t.callId)],
);

/** Small key/value store, e.g. `data_mode` = "demo" | "live". */
export const meta = pgTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
