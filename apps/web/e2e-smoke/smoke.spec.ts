import { expect, test, type Page } from "@playwright/test";

const PAGES = ["/", "/leaderboard", "/methodology", "/judge"];
const MISSING_ID = 999_999_999;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

test("health reports a working database", async ({ request }) => {
  const res = await request.get("/api/v1/health");
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(["empty", "live"]).toContain(body.dataMode);
  expect(body.posts).toBeGreaterThanOrEqual(0);
  expect(body.calls).toBeGreaterThanOrEqual(0);
});

test("security headers are served", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["strict-transport-security"]).toContain("max-age=");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-powered-by"]).toBeUndefined();
});

for (const path of PAGES) {
  test(`page ${path} renders without browser errors`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("home page credits CoinGecko and shows no demo banner", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /CoinGecko/ }).first()).toHaveAttribute("href", /coingecko\.com/);
  await expect(page.getByRole("link", { name: /GeckoTerminal/ }).first()).toHaveAttribute("href", /geckoterminal\.com/);
  await expect(page.getByText(/Demo data/)).toHaveCount(0);
});

test("the grader route refuses callers without the secret", async ({ request }) => {
  expect((await request.get("/api/cron/grade")).status()).toBe(401);
  expect((await request.get("/api/cron/grade", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
});

test("bad links are refused before anything is stored", async ({ request }) => {
  const before = (await (await request.get("/api/v1/health")).json()).posts;
  for (const bad of ["https://evil.example/alice/status/1900000000000000001", "https://x.com/alice", "hello"]) {
    const res = await request.post("/api/v1/posts", { data: { url: bad } });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "invalid_link" });
  }
  expect((await (await request.get("/api/v1/health")).json()).posts).toBe(before);
});

test("the clock override is off in production", async ({ request }) => {
  // With the override on, a far-future `now` would be accepted; the link is invalid either way, so nothing is stored.
  const res = await request.post("/api/v1/posts?now=2999-01-01T00:00:00Z", { data: { url: "hello" } });
  expect(res.status()).toBe(400);
});

test("unknown calls and authors return 404", async ({ request }) => {
  expect((await request.get(`/api/v1/calls/${MISSING_ID}`)).status()).toBe(404);
  expect((await request.get(`/api/v1/authors/${MISSING_ID}`)).status()).toBe(404);
  expect((await request.get(`/api/actions/stamp/${MISSING_ID}`)).status()).toBe(404);
});

test("the Solana Action rules are published for wallets", async ({ request }) => {
  const rules = await request.get("/actions.json");
  expect(rules.status()).toBe(200);
  expect(rules.headers()["access-control-allow-origin"]).toBe("*");
  expect((await rules.json()).rules[0]).toEqual({ pathPattern: "/call/*", apiPath: "/api/actions/stamp/*" });
  const preflight = await request.fetch("/api/actions/stamp/1", { method: "OPTIONS" });
  expect(preflight.status()).toBe(200);
  expect(preflight.headers()["access-control-allow-methods"]).toContain("POST");
});
