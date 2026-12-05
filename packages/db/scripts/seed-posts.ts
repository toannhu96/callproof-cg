/**
 * Check a list of X post links, exactly as the site does when someone pastes one.
 *
 *   COINGECKO_API_KEY=... ANTHROPIC_API_KEY=... pnpm seed:posts links.txt
 *
 * The file holds one link per line; blank lines and lines starting with # are
 * skipped. Posts already stored are left as they are, so the script can be re-run.
 * Uses DATABASE_URL when set, the local database otherwise.
 */
import { readFile } from "node:fs/promises";
import { classifyPost, createCoinGeckoClient, createCoinGeckoPrices, fetchPost, parsePostRef, PostReadError, ProviderError, resolveCoins, type ReceiptSink } from "@tr/core";
import { openDb } from "../src/client";
import { finishRun, ingestPost, receiptWriter, recheckPost, startRun, type ClassifyFn, type PricesFactory } from "../src/pipeline";

/** Pause between posts, to stay well inside every provider's rate limit. */
const PAUSE_MS = 1500;

const file = process.argv[2];
const coinGeckoKey = process.env.COINGECKO_API_KEY;
const anthropicKey = process.env.ANTHROPIC_API_KEY;
if (!file || !coinGeckoKey || !anthropicKey) {
  console.error("Usage: COINGECKO_API_KEY=... ANTHROPIC_API_KEY=... pnpm seed:posts <file-of-links>. Nothing was called.");
  process.exit(1);
}

const links = (await readFile(file, "utf8"))
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#"));

const coinGecko = (onReceipt: ReceiptSink) => createCoinGeckoClient({ apiKey: coinGeckoKey, onReceipt });
const prices: PricesFactory = (onReceipt) => createCoinGeckoPrices(coinGecko(onReceipt));
const classify: ClassifyFn = (post, onReceipt) => classifyPost(post, { apiKey: anthropicKey, onReceipt });

const handle = await openDb();
const { db } = handle;
const tally = new Map<string, number>();
const count = (status: string) => tally.set(status, (tally.get(status) ?? 0) + 1);

for (const [index, link] of links.entries()) {
  const label = `${index + 1}/${links.length}`;
  const ref = parsePostRef(link);
  if (!ref) {
    console.log(`${label}  invalid_link  ${link}`);
    count("invalid_link");
    continue;
  }
  if (await recheckPost(db, { postId: ref.postId, prices })) {
    console.log(`${label}  existing  ${link}`);
    count("existing");
    continue;
  }
  const runId = await startRun(db, "seed");
  const onReceipt = receiptWriter(db, runId);
  try {
    const post = await fetchPost(ref, { onReceipt, bearerToken: process.env.X_BEARER_TOKEN || undefined });
    const coins = await resolveCoins(coinGecko(onReceipt), post);
    const result = await ingestPost(db, { post, coins, prices, classify, source: "seed", runId });
    console.log(`${label}  ${result.status}${result.callId ? `  call #${result.callId}` : ""}  @${post.handle}`);
    count(result.status);
  } catch (error) {
    await finishRun(db, runId, {}, error instanceof Error ? error.message : String(error));
    if (!(error instanceof PostReadError) && !(error instanceof ProviderError)) throw error;
    console.log(`${label}  failed  ${link}  ${error.message}`);
    count("failed");
  }
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
}

console.log("Done:", Object.fromEntries(tally));
await handle.close();
