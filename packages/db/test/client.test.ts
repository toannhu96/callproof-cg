import { describe, expect, it } from "vitest";
import { openDb } from "../src/client";

describe("openDb", () => {
  it("uses a TCP Postgres driver for a DATABASE_URL, without connecting until the first query", async () => {
    // Nothing listens on this port; postgres-js connects lazily, so opening must still succeed.
    const handle = await openDb({ url: "postgresql://u:p@db.example.invalid:5432/default" });
    expect(handle.driver).toBe("postgres");
    await handle.close();
  });

  it("uses PGlite when no URL is given", async () => {
    const prev = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    const handle = await openDb({ dataDir: "memory://" });
    expect(handle.driver).toBe("pglite");
    await handle.close();
    if (prev !== undefined) process.env.DATABASE_URL = prev;
  });
});
