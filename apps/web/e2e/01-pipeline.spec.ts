import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const FAKE = "http://localhost:4319";
const AUTH = { Authorization: "Bearer e2e-secret" };
const T0 = Date.parse("2026-11-20T12:00:00.000Z");
const at = (ms: number) => new Date(T0 + ms).toISOString();
const HOUR = 3_600_000;
const WIF_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const DEAD_MINT = "So11111111111111111111111111111111111111112";
const WALLET = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A well-formed transaction signature: 64 bytes, base58-encoded. */
function signatureOf(seed: number): string {
  let n = 0n;
  for (let i = 0; i < 64; i++) n = (n << 8n) | BigInt(((i + 1) * 37 + seed * 11) % 255 + 1);
  let out = "";
  for (; n > 0n; n /= 58n) out = BASE58[Number(n % 58n)] + out;
  return out;
}

const link = (handle: string, id: string) => `https://x.com/${handle}/status/${id}`;
const xPost = (handle: string, postTime: number, text: string, extra: Record<string, unknown> = {}) => ({ handle, name: `${handle} display`, postTime, text, ...extra });

async function check(request: APIRequestContext, now: string, url: string) {
  return request.post(`/api/v1/posts?now=${encodeURIComponent(now)}`, { data: { url } });
}

async function control(request: APIRequestContext, patch: Record<string, unknown>) {
  const res = await request.post(`${FAKE}/__control`, { data: patch });
  expect(res.ok()).toBe(true);
}

/** Fails the test on any browser console error or page crash. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

test.describe.configure({ mode: "serial" });

test("the grader route refuses callers without the secret, and the old recorder route is gone", async ({ request }) => {
  expect((await request.get("/api/cron/grade")).status()).toBe(401);
  expect((await request.get("/api/cron/grade", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
  expect((await request.get("/api/cron/record", { headers: AUTH })).status()).toBe(404);
});

test("empty database: honest empty states, attribution visible, no demo banner", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await expect(page.getByText("No calls recorded yet")).toBeVisible();
  await expect(page.getByText(/Demo data/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: /CoinGecko/ }).first()).toHaveAttribute("href", /coingecko\.com/);
  await expect(page.getByRole("link", { name: /GeckoTerminal/ }).first()).toHaveAttribute("href", /geckoterminal\.com/);
  expect(errors).toEqual([]);
});

test("a checked X link becomes a call, priced by CoinGecko and graded at once for every horizon passed", async ({ request }) => {
  // Prices from T0: WIF up 1%/h, ETH down 0.2%/h, BTC up 0.2%/h.
  await control(request, {
    t0: T0,
    coins: {
      bitcoin: { symbol: "btc", name: "Bitcoin", rank: 1, base: 60000, perHour: 0.002 },
      ethereum: { symbol: "eth", name: "Ethereum", rank: 2, base: 2000, perHour: -0.002 },
    },
    tokens: {
      [WIF_MINT]: { symbol: "WIF", name: "dogwifhat", base: 2, perHour: 0.01 },
      [DEAD_MINT]: { symbol: "DEAD", name: "Dead Token", base: 1, perHour: 0, diedAt: T0 - 3 * HOUR },
    },
    posts: {
      "1900000000000000001": xPost("alice", T0 - 2 * HOUR, `[bull] aping this, ca: ${WIF_MINT}`),
      "1900000000000000002": xPost("bob", T0 - 2 * HOUR, "[bear] $ETH rejected at resistance; expecting 1800.", { symbols: ["ETH"] }),
      "1900000000000000003": xPost("carol", T0 - 3 * HOUR, "[news] Exchange lists a new $ETH product.", { symbols: ["ETH"] }),
      "1900000000000000004": xPost("dave", T0 - 2 * HOUR, "[bull] [coin1] $ETH is boring, $BTC breakout incoming.", { symbols: ["ETH", "BTC"] }),
      "1900000000000000005": xPost("erin", T0 - 2 * HOUR, "gm, nothing to see here"),
      "1900000000000000006": xPost("frank", T0 - 2 * HOUR, "[bull] $NOPE to the moon"),
      "1900000000000000007": xPost("gina", T0 - 2 * HOUR, `[bull] still holding ${DEAD_MINT}`),
      "1900000000000000008": xPost("hank", T0 + HOUR, "[bull] $BTC to new highs this week.", { widgetDown: true }),
    },
  });

  const alice = await (await check(request, at(0), link("alice", "1900000000000000001"))).json();
  expect(alice).toMatchObject({ ok: true, status: "created", postId: "1900000000000000001" });
  const bob = await (await check(request, at(0), `https://twitter.com/bob/status/1900000000000000002?s=20`)).json();
  expect(bob).toMatchObject({ ok: true, status: "created" });
  expect(await (await check(request, at(0), link("carol", "1900000000000000003"))).json()).toMatchObject({ ok: true, status: "not_a_call", callId: null });
  const dave = await (await check(request, at(0), link("dave", "1900000000000000004"))).json();
  expect(await (await check(request, at(0), link("erin", "1900000000000000005"))).json()).toMatchObject({ ok: true, status: "no_coin" });
  expect(await (await check(request, at(0), link("frank", "1900000000000000006"))).json()).toMatchObject({ ok: true, status: "unknown_coin" });
  const gina = await (await check(request, at(0), link("gina", "1900000000000000007"))).json();

  // A Solana token is priced from one-minute pool candles, so the 1h horizon is graded.
  const aliceCall = await (await request.get(`/api/v1/calls/${alice.callId}`)).json();
  expect(aliceCall.coin).toMatchObject({ id: `solana:${WIF_MINT}`, symbol: "WIF", source: "onchain", address: WIF_MINT });
  expect(aliceCall.outcomes.find((o: { horizon: string }) => o.horizon === "1h")).toMatchObject({ status: "graded", result: "hit" });
  expect(new Set(aliceCall.receipts.map((r: { provider: string }) => r.provider))).toEqual(new Set(["x", "coingecko", "anthropic"]));
  expect(aliceCall.receipts.some((r: { endpoint: string }) => r.endpoint.endsWith(`/tokens/${WIF_MINT}/ohlcv/minute`))).toBe(true);
  expect(JSON.stringify(aliceCall)).not.toContain("e2e-fake-key");

  // A listed coin has hourly history only: the 1h horizon is skipped, not guessed.
  const bobCall = await (await request.get(`/api/v1/calls/${bob.callId}`)).json();
  expect(bobCall.coin).toMatchObject({ id: "ethereum", source: "coingecko" });
  expect(bobCall.outcomes.find((o: { horizon: string }) => o.horizon === "1h")).toMatchObject({ status: "skipped" });

  // The classifier chose the second coin the post names.
  expect((await (await request.get(`/api/v1/calls/${dave.callId}`)).json()).coin.id).toBe("bitcoin");

  // A token whose pool stopped trading before the post has no price: recorded as missing, never as zero.
  const ginaCall = await (await request.get(`/api/v1/calls/${gina.callId}`)).json();
  expect(ginaCall.entryPrice).toBeNull();
  expect(ginaCall.outcomes.every((o: { status: string }) => o.status === "missing")).toBe(true);

  expect(await (await request.get("/api/v1/health")).json()).toMatchObject({ dataMode: "live", posts: 5, calls: 4 });
});

test("bad links are refused and a post is only stored once", async ({ request }) => {
  for (const bad of ["https://evil.example/alice/status/1900000000000000001", "https://x.com/alice", "hello"]) {
    const res = await check(request, at(HOUR), bad);
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "invalid_link" });
  }
  expect((await request.post("/api/v1/posts", { data: "not json", headers: { "Content-Type": "text/plain" } })).status()).toBe(400);
  const missing = await check(request, at(HOUR), link("nobody", "1900000000000000999"));
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toMatchObject({ error: "not_found" });

  expect(await (await check(request, at(HOUR), link("bob", "1900000000000000002"))).json()).toMatchObject({ ok: true, status: "existing" });
  expect((await (await request.get("/api/v1/health")).json()).posts).toBe(5);
});

test("the scheduled grader adds the 24h grades from CoinGecko history", async ({ request }) => {
  const graded = await (await request.get(`/api/cron/grade?now=${encodeURIComponent(at(30 * HOUR))}`, { headers: AUTH })).json();
  expect(graded.stats).toMatchObject({ graded: 3, authorsUpdated: 3 });
  expect((await (await request.get("/api/v1/health")).json()).graded24h).toBe(3);
});

test("pages show the graded results and the evidence behind them", async ({ page }) => {
  const errors = watchErrors(page);

  await page.goto("/");
  await expect(page.getByText(/Demo data/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Totals" }).getByText("Calls graded")).toBeVisible();
  const feed = page.getByRole("region", { name: "Latest calls" });
  const bob = feed.getByRole("listitem").filter({ hasText: "bob" });
  await expect(bob.getByText("Hit", { exact: true })).toBeVisible();
  await expect(bob.getByText("+4.7% in 24h")).toBeVisible(); // ETH fell 4.7% over the 24h after bob's bearish call
  await expect(feed.getByRole("listitem").filter({ hasText: "alice" }).getByText("Solana", { exact: true })).toBeVisible();
  await expect(feed.getByText("carol")).toHaveCount(0);

  await bob.getByRole("link", { name: "See the evidence" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("@bob's bearish call on ETH");
  const outcomes = page.getByRole("table").filter({ hasText: "vs BTC" });
  await expect(outcomes.getByRole("row", { name: /^1h/ })).toContainText("Not graded");
  await expect(outcomes.getByRole("row", { name: /^24h/ })).toContainText("4.7%");
  await expect(outcomes.getByRole("row", { name: /^24h/ })).toContainText("9.6%"); // BTC rose 4.9%, so the bearish call beat it by 9.6 points
  await expect(page.getByText(/hourly history for listed coins/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Original post on X/ })).toHaveAttribute("href", "https://x.com/bob/status/1900000000000000002");
  const receipts = page.getByRole("region", { name: "Receipts" });
  await expect(receipts.getByText("/coins/ethereum/market_chart/range", { exact: true }).first()).toBeVisible();
  await expect(receipts.getByText(/x-cg-pro-api-key: \$COINGECKO_API_KEY/).first()).toBeVisible();
  await expect(receipts.getByText(/sha256 [0-9a-f]{64}/).first()).toBeVisible();
  await expect(page.getByTestId("proof-hash")).toHaveText(/^[0-9a-f]{64}$/);

  await page.getByRole("link", { name: "bob display" }).first().click();
  await expect(page.locator('a[href="https://x.com/bob"]').first()).toBeVisible();

  for (const path of ["/leaderboard", "/judge", "/methodology"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/CoinMarketCap|CMC /)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("pasting a link on the home page opens the graded call, read through the fallback when the widget endpoint is down", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const form = page.getByRole("region", { name: "Check a call" });
  await form.getByLabel("Check a call").fill("https://x.com/hank/status/1900000000000000008");
  await form.getByRole("button", { name: "Check call" }).click();
  // The widget endpoint is down for this post, so it is read from oEmbed and its time comes from the post id.
  await expect(page).toHaveURL(/\/call\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("@hank's bullish call on BTC");
  await expect(page.getByText(/X's oEmbed endpoint/)).toBeVisible();

  await page.goto("/");
  await form.getByLabel("Check a call").fill("https://example.com/hank/status/1900000000000000008");
  await form.getByRole("button", { name: "Check call" }).click();
  await expect(form.getByRole("status")).toContainText("not an X post link");
  expect(errors.filter((e) => !e.includes("400"))).toEqual([]);
});

test("the Solana Action describes the stamp and returns a memo transaction for the wallet to sign", async ({ request }) => {
  const rules = await request.get("/actions.json");
  expect(rules.headers()["access-control-allow-origin"]).toBe("*");
  expect((await rules.json()).rules[0]).toEqual({ pathPattern: "/call/*", apiPath: "/api/actions/stamp/*" });

  const preflight = await request.fetch("/api/actions/stamp/1", { method: "OPTIONS" });
  expect(preflight.status()).toBe(200);
  expect(preflight.headers()["access-control-allow-methods"]).toContain("POST");

  const meta = await request.get("/api/actions/stamp/1");
  expect(meta.headers()["x-blockchain-ids"]).toBe("solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1");
  expect(await meta.json()).toMatchObject({ type: "action", label: "Stamp on Solana", icon: "http://localhost:3200/logo-mark.svg" });
  expect((await request.get("/api/actions/stamp/999999")).status()).toBe(404);

  const proof = await (await request.get("/api/v1/calls/1/proofs")).json();
  const built = await request.post("/api/actions/stamp/1", { data: { account: WALLET } });
  expect(built.status()).toBe(200);
  const body = await built.json();
  expect(body.type).toBe("transaction");
  // The unsigned transaction carries the memo in clear text, and the memo program's address.
  expect(Buffer.from(body.transaction, "base64").toString("latin1")).toContain(proof.memo);
  expect(proof.memo).toBe(`callproof:v1:${proof.hash}`);

  expect((await request.post("/api/actions/stamp/1", { data: { account: "not-an-address" } })).status()).toBe(400);
  expect((await request.post("/api/actions/stamp/1", { data: {} })).status()).toBe(400);
});

test("a stamp is stored only after the transaction is read back from Solana with the right memo", async ({ request, page }) => {
  const proof = await (await request.get("/api/v1/calls/1/proofs")).json();
  expect(proof.stamps).toEqual([]);
  const chainTx = (memo: string, err: unknown = null) => ({
    slot: 4242,
    blockTime: Math.floor((T0 + 31 * HOUR) / 1000),
    meta: { err },
    transaction: { message: { accountKeys: [{ pubkey: WALLET, signer: true, writable: true }, { pubkey: MEMO_PROGRAM, signer: false, writable: false }], instructions: [{ programId: MEMO_PROGRAM, parsed: memo }] } },
  });
  const [good, wrong, failed] = [signatureOf(1), signatureOf(2), signatureOf(3)];
  await control(request, { transactions: { [good]: chainTx(proof.memo), [wrong]: chainTx(`callproof:v1:${"0".repeat(64)}`), [failed]: chainTx(proof.memo, { InstructionError: [0, "Custom"] }) } });

  expect((await request.post("/api/v1/calls/1/proofs", { data: { signature: "short" } })).status()).toBe(400);
  const wrongRes = await request.post("/api/v1/calls/1/proofs", { data: { signature: wrong } });
  expect(wrongRes.status()).toBe(422);
  expect(await wrongRes.json()).toMatchObject({ ok: false, error: "wrong_memo" });
  expect(await (await request.post("/api/v1/calls/1/proofs", { data: { signature: failed } })).json()).toMatchObject({ ok: false, error: "failed" });

  const saved = await request.post("/api/v1/calls/1/proofs", { data: { signature: good } });
  expect(saved.status()).toBe(201);
  expect(await saved.json()).toMatchObject({ ok: true, created: true, signer: WALLET, explorerUrl: `https://explorer.solana.com/tx/${good}?cluster=devnet` });
  expect((await request.post("/api/v1/calls/1/proofs", { data: { signature: good } })).status()).toBe(200);
  expect((await (await request.get("/api/v1/calls/1/proofs")).json()).stamps).toHaveLength(1);

  const errors = watchErrors(page);
  await page.goto("/call/1");
  const section = page.getByRole("region", { name: "Proof on Solana" });
  await expect(section.getByText("Verified on chain")).toBeVisible();
  await expect(section.getByRole("link", { name: /View transaction/ })).toHaveAttribute("href", `https://explorer.solana.com/tx/${good}?cluster=devnet`);
  await expect(section.getByText(/No Solana wallet was found/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a missing CoinGecko key is reported plainly, not as a crash", async ({ request }) => {
  await control(request, { keyMissing: true, posts: { "1900000000000000010": xPost("ivy", T0, "[bull] $ETH up", { symbols: ["ETH"] }) } });
  const res = await check(request, at(40 * HOUR), link("ivy", "1900000000000000010"));
  expect(res.status()).toBe(502);
  expect(await res.json()).toMatchObject({ ok: false, error: "prices_unavailable" });
  await control(request, { keyMissing: false });
});
