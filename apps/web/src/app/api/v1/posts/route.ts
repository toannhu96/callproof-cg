import { fetchPost, parsePostRef, PostReadError, ProviderError, resolveCoins } from "@tr/core";
import { finishRun, ingestPost, receiptWriter, recheckPost, startRun } from "@tr/db";
import { classifier, coinGeckoFactory, pricesFactory, xReaderOptions } from "@/lib/providers";
import { clockOverride, db, json, rateLimited } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 2 * 1024;
const DEFAULT_CHECKS_PER_MINUTE = 10;

const MESSAGES: Record<string, string> = {
  invalid_link: "That is not an X post link. It should look like https://x.com/username/status/1234567890123456789",
  not_found: "X has no public post with that id. It may be deleted, private or from a protected account.",
  unavailable: "X is not answering our requests right now. Try again in a minute.",
  prices_unavailable: "CoinGecko is not answering our requests right now. Try again in a minute.",
  rate_limited: "Too many checks from your network. Wait a minute and try again.",
  not_configured: "This deployment has no CoinGecko key, so it cannot price posts.",
  check_failed: "Something went wrong while checking that post.",
};

const fail = (request: Request, error: string, status: number) => json({ ok: false, error, message: MESSAGES[error] ?? MESSAGES.check_failed }, request, { status, cache: "no-store" });

async function readUrl(request: Request): Promise<string | null> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return null;
  try {
    const url = (JSON.parse(raw) as { url?: unknown }).url;
    return typeof url === "string" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Check one X post by its link.
 *
 * Only the post id (and handle) is taken from the request. Our server reads the
 * post from X, finds the coins it names on CoinGecko, has the text read for a
 * direction, prices the call from CoinGecko history and grades every horizon
 * already passed. Every outside request is stored as a receipt under one run.
 */
export async function POST(request: Request) {
  if (rateLimited(request, Number(process.env.TR_CHECKS_PER_MINUTE) || DEFAULT_CHECKS_PER_MINUTE)) return fail(request, "rate_limited", 429);
  const coinGecko = coinGeckoFactory();
  const prices = pricesFactory();
  if (!coinGecko || !prices) return fail(request, "not_configured", 503);

  const url = await readUrl(request);
  const ref = url === null ? null : parsePostRef(url);
  if (!ref) return fail(request, "invalid_link", 400);

  const database = await db();
  const now = clockOverride(request);
  try {
    // A post already stored is not read from X again; only horizons that came due are graded.
    const known = await recheckPost(database, { postId: ref.postId, prices, classify: classifier(), now });
    if (known) return json({ ok: true, ...known }, request, { cache: "no-store" });

    const runId = await startRun(database, "ingest", now);
    const onReceipt = receiptWriter(database, runId);
    const read = async () => {
      const post = await fetchPost(ref, xReaderOptions(onReceipt));
      return { post, coins: await resolveCoins(coinGecko(onReceipt), post) };
    };
    // Reading can fail before the pipeline owns the run; from ingestPost on, the pipeline finishes it.
    const { post, coins } = await read().catch(async (e: unknown) => {
      await finishRun(database, runId, { postId: ref.postId }, e instanceof Error ? e.message : String(e), now);
      throw e;
    });
    const result = await ingestPost(database, { post, coins, prices, classify: classifier(), now, runId });
    return json({ ok: true, ...result }, request, { cache: "no-store" });
  } catch (e) {
    if (e instanceof PostReadError) return fail(request, e.kind, e.kind === "not_found" ? 404 : 502);
    if (e instanceof ProviderError && e.provider === "coingecko") return fail(request, "prices_unavailable", 502);
    console.error("post check failed", ref.postId, e);
    return fail(request, "check_failed", 500);
  }
}
