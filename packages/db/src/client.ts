import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { MIGRATIONS } from "./migrations.generated";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  db: Db;
  /** "postgres" for a server in DATABASE_URL, "pglite" for local development and tests. */
  driver: "postgres" | "pglite";
  close: () => Promise<void>;
}

/** Apply any migrations not yet recorded. Safe to call on every start. */
export async function migrate(db: Db): Promise<string[]> {
  await db.execute(sql`create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())`);
  const done = await db.execute(sql`select name from _migrations`);
  const rows = (Array.isArray(done) ? done : (done as { rows: unknown[] }).rows) as { name: string }[];
  const applied = new Set(rows.map((r) => r.name));
  const ran: string[] = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.name)) continue;
    for (const statement of migration.statements) await db.execute(sql.raw(statement));
    await db.execute(sql`insert into _migrations (name) values (${migration.name})`);
    ran.push(migration.name);
  }
  return ran;
}

/**
 * Open the database.
 *  - DATABASE_URL set  -> any Postgres server over TCP with verified TLS (postgres-js).
 *    One connection per process suits serverless functions; prepared statements
 *    are off because gateways and poolers (TiDB Cloud's, PgBouncer) often reject them.
 *  - otherwise         -> PGlite, a real Postgres compiled to WASM, in a local folder.
 *    Pass `dataDir: "memory://"` for an ephemeral test database.
 */
export async function openDb(options: { url?: string; dataDir?: string } = {}): Promise<DbHandle> {
  const url = options.url ?? process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, { ssl: localHost(url) ? false : "verify-full", max: 1, prepare: false, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
    const db = drizzle(client, { schema }) as unknown as Db;
    return { db, driver: "postgres", close: () => client.end({ timeout: 5 }) };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite(options.dataDir ?? process.env.PGLITE_DIR ?? (await defaultDataDir()));
  const db = drizzle(client, { schema }) as unknown as Db;
  await migrate(db);
  return { db, driver: "pglite", close: () => client.close() };
}

/** A server on this machine (e.g. a local Postgres in Docker) usually has no TLS. */
function localHost(url: string): boolean {
  try {
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** `<workspace root>/.pglite`, so the web app and the scripts share one local database. */
async function defaultDataDir(): Promise<string> {
  const { existsSync } = await import("node:fs");
  const { dirname, join } = await import("node:path");
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return join(dir, ".pglite");
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return join(process.cwd(), ".pglite");
}

/**
 * Process-wide handle for the web app.
 *
 * Kept on globalThis, not in a module variable: Next.js bundles pages and each
 * API route separately, so a module variable gives every bundle its own copy.
 * With PGlite that meant several in-process databases on one folder, each blind
 * to the others' writes (found by the end-to-end suite).
 */
const globalForDb = globalThis as typeof globalThis & { __trDb?: Promise<DbHandle> };

export function getDb(): Promise<DbHandle> {
  globalForDb.__trDb ??= openDb();
  return globalForDb.__trDb;
}
