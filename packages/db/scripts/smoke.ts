/**
 * Check that the database in DATABASE_URL supports everything CallProof uses.
 *
 *   DATABASE_URL=... pnpm --filter @tr/db smoke
 *
 * Run `pnpm --filter @tr/db migrate` first. Each check prints PASS or FAIL with the
 * server's error, so a gap in a Postgres-compatible server is named exactly. Leaves
 * nothing behind: the scratch table is dropped and the scratch meta row deleted.
 */
import { eq, sql } from "drizzle-orm";
import { openDb } from "../src/client";
import * as q from "../src/queries";
import { meta } from "../src/schema";

if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL to the database to check.");
  process.exit(2);
}

const handle = await openDb();
const { db } = handle;
let failed = 0;

async function check(name: string, fn: () => Promise<unknown>) {
  try {
    const detail = await fn();
    const shown = typeof detail === "string" || typeof detail === "number" ? `  (${detail})` : "";
    console.log(`PASS  ${name}${shown}`);
  } catch (error) {
    failed++;
    const e = error as { message?: string; code?: string };
    console.log(`FAIL  ${name}  ${e.code ? `[${e.code}] ` : ""}${e.message ?? String(error)}`);
  }
}

const rows = (r: unknown) => (Array.isArray(r) ? r : (r as { rows: unknown[] }).rows) as Record<string, unknown>[];
const T = sql.raw("_tr_smoke");

await check("server version", async () => rows(await db.execute(sql`select version() as v`))[0]?.v);
await check("migrations applied", async () => rows(await db.execute(sql`select name from _migrations order by name`)).map((r) => r.name).join(", "));
if (failed) {
  console.log("\nNo schema yet. Run `pnpm --filter @tr/db migrate` with the same DATABASE_URL first.");
  await handle.close();
  process.exit(1);
}

// SQL features, on a scratch table.
await check("create table: serial, jsonb, timestamptz, double precision, unique", () =>
  db.execute(sql`create table if not exists ${T} (id serial primary key, k text not null unique, n double precision, j jsonb, at timestamptz not null default now())`),
);
await check("insert ... returning", async () => rows(await db.execute(sql`insert into ${T} (k, n, j) values ('a', 1.5, '{"x":1}'::jsonb) returning id`))[0]?.id);
await check("on conflict do nothing", () => db.execute(sql`insert into ${T} (k, n) values ('a', 9) on conflict do nothing`));
await check("on conflict (k) do update ... returning", async () => {
  const r = rows(await db.execute(sql`insert into ${T} (k, n) values ('a', 2.5) on conflict (k) do update set n = excluded.n returning n`));
  if (Number(r[0]?.n) !== 2.5) throw new Error(`expected 2.5, got ${r[0]?.n}`);
});
await check("count(*) filter (where ...)", async () => {
  await db.execute(sql`insert into ${T} (k, n) values ('b', -1) on conflict do nothing`);
  const r = rows(await db.execute(sql`select count(*) filter (where n > 0) as pos, count(*) as total from ${T}`))[0];
  if (Number(r?.pos) !== 1 || Number(r?.total) !== 2) throw new Error(`expected 1 of 2, got ${r?.pos} of ${r?.total}`);
});
await check("jsonb read", async () => rows(await db.execute(sql`select j->>'x' as x from ${T} where k = 'a'`))[0]?.x ?? "null");
await check("timestamptz round trip", async () => {
  const at = new Date("2026-12-01T12:34:56.789Z");
  await db.execute(sql`update ${T} set at = ${at.toISOString()}::timestamptz where k = 'a'`);
  const got = rows(await db.execute(sql`select at from ${T} where k = 'a'`))[0]?.at;
  if (new Date(got as string).getTime() !== at.getTime()) throw new Error(`stored ${at.toISOString()}, read ${String(got)}`);
});
await check("drop scratch table", () => db.execute(sql`drop table if exists ${T}`));

// The app's own upsert and every read query, on the real schema.
await check("app upsert (meta)", async () => {
  await q.setMeta(db, "smoke_check", new Date().toISOString());
  await q.setMeta(db, "smoke_check", "again");
  await db.delete(meta).where(eq(meta.key, "smoke_check"));
});
await check("getDataMode", () => q.getDataMode(db));
await check("getOverview", async () => JSON.stringify(await q.getOverview(db)).slice(0, 80));
await check("getFeed", async () => `${(await q.getFeed(db, { limit: 5 })).length} calls`);
await check("getLeaderboard", async () => `${(await q.getLeaderboard(db)).length} authors`);
await check("getPopularityVsAccuracy", () => q.getPopularityVsAccuracy(db).then(() => undefined));
await check("getVerdictScorecard", () => q.getVerdictScorecard(db).then(() => undefined));
await check("getAuthor", () => q.getAuthor(db, "nobody").then(() => undefined));
await check("getAuthorCalls", () => q.getAuthorCalls(db, 1, 5).then(() => undefined));
await check("getCall", () => q.getCall(db, 1).then(() => undefined));
await check("getRecentReceipts", () => q.getRecentReceipts(db, 5).then(() => undefined));
await check("getLatestGradedCallId", () => q.getLatestGradedCallId(db));

await handle.close();
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
