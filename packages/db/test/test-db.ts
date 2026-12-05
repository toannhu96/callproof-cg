import postgres from "postgres";
import { migrate, openDb, type DbHandle } from "../src/client";

/**
 * A fresh, empty database for one test suite.
 *  - default: in-memory PGlite.
 *  - TEST_DATABASE_URL set (a server whose user may create databases): a new
 *    database on that server, migrated, and dropped again on close. This runs the
 *    same suite through the production driver.
 */
export async function testDb(): Promise<DbHandle> {
  const admin = process.env.TEST_DATABASE_URL;
  if (!admin) return openDb({ dataDir: "memory://" });
  const name = `tr_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const sqlAdmin = postgres(admin, { max: 1, onnotice: () => {} });
  await sqlAdmin.unsafe(`create database ${name}`);
  const url = new URL(admin);
  url.pathname = `/${name}`;
  const handle = await openDb({ url: url.toString() });
  await migrate(handle.db);
  return {
    ...handle,
    close: async () => {
      await handle.close();
      await sqlAdmin.unsafe(`drop database if exists ${name}`);
      await sqlAdmin.end();
    },
  };
}
