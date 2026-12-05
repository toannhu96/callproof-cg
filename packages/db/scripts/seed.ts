/**
 * Fill a LOCAL database with synthetic demo data. Refuses to touch a remote
 * database unless --force-remote is passed, so demo rows cannot leak into production.
 */
import { openDb } from "../src/client";
import { seedDemo } from "../src/demo";

if (process.env.DATABASE_URL && !process.argv.includes("--force-remote")) {
  console.error("DATABASE_URL is set. Refusing to seed demo data into a remote database.");
  process.exit(1);
}
const handle = await openDb();
const result = await seedDemo(handle.db);
console.log("Seeded demo data:", result);
await handle.close();
