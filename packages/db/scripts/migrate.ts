/** Apply pending migrations to the database in DATABASE_URL (or the local one). */
import { migrate, openDb } from "../src/client";

const handle = await openDb();
const ran = await migrate(handle.db);
console.log(ran.length ? `Applied: ${ran.join(", ")}` : "Database is up to date.");
await handle.close();
