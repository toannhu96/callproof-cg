CREATE TABLE "api_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"run_id" integer,
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"params" jsonb NOT NULL,
	"http_status" integer NOT NULL,
	"error_code" text,
	"body_sha256" text NOT NULL,
	"elapsed_ms" integer NOT NULL,
	"attempts" integer NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "author_stats" (
	"author_id" integer NOT NULL,
	"horizon" text NOT NULL,
	"graded" integer NOT NULL,
	"hits" integer NOT NULL,
	"misses" integer NOT NULL,
	"flats" integer NOT NULL,
	"hit_rate" double precision,
	"wilson_lower" double precision,
	"wilson_upper" double precision,
	"mean_return_pct" double precision,
	"mean_alpha_pct" double precision,
	"total_calls" integer DEFAULT 0 NOT NULL,
	"total_likes" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "author_stats_author_id_horizon_pk" PRIMARY KEY("author_id","horizon")
);
--> statement-breakpoint
CREATE TABLE "authors" (
	"id" serial PRIMARY KEY NOT NULL,
	"nickname" text NOT NULL,
	"handle" text,
	"display_name" text,
	"followers" integer,
	"avatar_url" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "authors_nickname_unique" UNIQUE("nickname"),
	CONSTRAINT "authors_handle_unique" UNIQUE("handle")
);
--> statement-breakpoint
CREATE TABLE "calls" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" text NOT NULL,
	"coin_id" text NOT NULL,
	"author_id" integer NOT NULL,
	"direction" text NOT NULL,
	"direction_source" text NOT NULL,
	"post_time" timestamp with time zone NOT NULL,
	"entry_price" double precision,
	"entry_price_at" timestamp with time zone,
	"btc_entry_price" double precision,
	"drift_1h_pct" double precision,
	"drift_24h_pct" double precision
);
--> statement-breakpoint
CREATE TABLE "coins" (
	"id" text PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"name" text,
	"source" text NOT NULL,
	"address" text,
	"coingecko_id" text,
	"image_url" text
);
--> statement-breakpoint
CREATE TABLE "meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outcomes" (
	"call_id" integer NOT NULL,
	"horizon" text NOT NULL,
	"status" text NOT NULL,
	"exit_price" double precision,
	"exit_price_at" timestamp with time zone,
	"raw_return_pct" double precision,
	"directional_return_pct" double precision,
	"alpha_vs_btc_pct" double precision,
	"result" text,
	"graded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outcomes_call_id_horizon_pk" PRIMARY KEY("call_id","horizon")
);
--> statement-breakpoint
CREATE TABLE "post_coins" (
	"post_id" text NOT NULL,
	"coin_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "post_coins_post_id_coin_id_pk" PRIMARY KEY("post_id","coin_id")
);
--> statement-breakpoint
CREATE TABLE "posts" (
	"id" text PRIMARY KEY NOT NULL,
	"author_id" integer NOT NULL,
	"text" text NOT NULL,
	"post_time" timestamp with time zone NOT NULL,
	"like_count" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'link' NOT NULL,
	"read_from" text,
	"time_error_ms" integer DEFAULT 0 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_seen_run_id" integer,
	"class_status" text DEFAULT 'pending' NOT NULL,
	"call_probability" double precision,
	"news_probability" double precision,
	"direction_confidence" double precision,
	"specificity" double precision
);
--> statement-breakpoint
CREATE TABLE "price_snapshots" (
	"coin_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"price_usd" double precision NOT NULL,
	"run_id" integer,
	CONSTRAINT "price_snapshots_coin_id_at_pk" PRIMARY KEY("coin_id","at")
);
--> statement-breakpoint
CREATE TABLE "proofs" (
	"id" serial PRIMARY KEY NOT NULL,
	"call_id" integer NOT NULL,
	"hash" text NOT NULL,
	"signature" text NOT NULL,
	"signer" text NOT NULL,
	"cluster" text NOT NULL,
	"slot" integer,
	"block_time" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proofs_signature_unique" UNIQUE("signature")
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"stats" jsonb,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "verdicts" (
	"call_id" integer PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"reasons" jsonb NOT NULL,
	"inputs" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_receipts" ADD CONSTRAINT "api_receipts_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "author_stats" ADD CONSTRAINT "author_stats_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_coin_id_coins_id_fk" FOREIGN KEY ("coin_id") REFERENCES "public"."coins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcomes" ADD CONSTRAINT "outcomes_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_coins" ADD CONSTRAINT "post_coins_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_coins" ADD CONSTRAINT "post_coins_coin_id_coins_id_fk" FOREIGN KEY ("coin_id") REFERENCES "public"."coins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_snapshots" ADD CONSTRAINT "price_snapshots_coin_id_coins_id_fk" FOREIGN KEY ("coin_id") REFERENCES "public"."coins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proofs" ADD CONSTRAINT "proofs_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verdicts" ADD CONSTRAINT "verdicts_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_receipts_fetched_idx" ON "api_receipts" USING btree ("fetched_at");--> statement-breakpoint
CREATE INDEX "api_receipts_endpoint_idx" ON "api_receipts" USING btree ("endpoint");--> statement-breakpoint
CREATE UNIQUE INDEX "calls_post_coin_uq" ON "calls" USING btree ("post_id","coin_id");--> statement-breakpoint
CREATE INDEX "calls_author_idx" ON "calls" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "calls_post_time_idx" ON "calls" USING btree ("post_time");--> statement-breakpoint
CREATE INDEX "outcomes_call_idx" ON "outcomes" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "posts_post_time_idx" ON "posts" USING btree ("post_time");--> statement-breakpoint
CREATE INDEX "posts_author_idx" ON "posts" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "posts_class_status_idx" ON "posts" USING btree ("class_status");--> statement-breakpoint
CREATE INDEX "proofs_call_idx" ON "proofs" USING btree ("call_id");