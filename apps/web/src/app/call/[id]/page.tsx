import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { coinSource, explorerTxUrl, GRADING, HORIZONS, PRICING, proofMemo, REASON_TEXT, receiptToCurl, WALLET_CHAINS, type VerdictReason } from "@tr/core";
import { getCall, getCallProof } from "@tr/db";
import { StampButton } from "@/components/stamp-button";
import { Avatar, Card, Change, CoinTag, DirectionChip, ResultChip, TextLink, Time, VerdictChip } from "@/components/ui";
import { coinUrl, shortAddress, usd, utc, xPostUrl } from "@/lib/format";
import { pricesNow } from "@/lib/prices";
import { db } from "@/lib/server";
import { solanaCluster } from "@/lib/solana";

const PROVIDER_NAMES = { coingecko: "CoinGecko API", x: "X", anthropic: "Anthropic API" } as const;
const READ_FROM = { syndication: "X's embed data", oembed: "X's oEmbed endpoint", api: "the X API" } as const;

async function load(idParam: string) {
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) return null;
  const database = await db();
  const call = await getCall(database, id);
  return call ? { ...call, proof: await getCallProof(database, id) } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const c = await load((await params).id);
  // Raised here, before streaming starts, so the response status is a real 404.
  if (!c) notFound();
  return { title: `@${c.handle ?? c.nickname} on ${c.symbol}`, description: `Evidence for one graded call on ${c.symbol}.` };
}

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const c = await load((await params).id);
  if (!c) notFound();
  const isDemo = c.postId.startsWith("demo-");
  const reasons = (c.verdictRow?.reasons ?? []) as VerdictReason[];
  const now = isDemo ? undefined : (await pricesNow([c.coinId])).get(c.coinId);
  const sincePost = now && c.call.entryPrice ? ((now.priceUsd - c.call.entryPrice) / c.call.entryPrice) * 100 : null;
  // The same move seen from the call's side: a fall is good for a bearish call.
  const sincePostForCall = sincePost === null ? null : c.direction === "bullish" ? sincePost : -sincePost;
  const handle = c.handle ?? c.nickname;
  const onchain = coinSource(c.coinId) === "onchain";
  const cluster = solanaCluster();
  const lookup = coinUrl({ coingeckoId: c.coingeckoId, address: c.coinAddress });
  const actionPath = `/api/actions/stamp/${c.callId}`;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3 text-xs font-medium text-ink-3">
        <Link href="/" className="font-semibold text-accent hover:underline">
          Feed
        </Link>{" "}
        / Call #{c.callId}
      </nav>

      <h1 className="mb-4 text-[25px] leading-tight font-bold">
        @{handle}&apos;s {c.direction} call on {c.symbol}
      </h1>

      <Card className="mb-6 p-5">
        <div className="flex items-center gap-3">
          <Avatar name={c.nickname} src={c.avatarUrl} size={44} />
          <div className="min-w-0">
            <Link href={`/author/${c.authorId}`} className="font-bold hover:text-accent">
              {c.displayName ?? c.nickname}
            </Link>
            {c.displayName ? <span className="ml-2 text-sm text-ink-3">@{handle}</span> : null}
            <div className="text-sm">
              <Time date={c.postTime} errorMs={c.post.timeErrorMs} /> <span className="text-ink-3">· {c.post.timeErrorMs > 0 ? "about " : ""}{utc(c.postTime)}</span>
            </div>
          </div>
        </div>
        {c.post.text.length > 420 ? (
          <details className="group mt-4">
            <summary className="cursor-pointer list-none">
              <blockquote className="line-clamp-4 border-l-2 border-border pl-4 text-[15px] break-words whitespace-pre-line group-open:line-clamp-none">{c.post.text}</blockquote>
              <span className="mt-1 inline-block pl-4 text-sm font-semibold text-accent group-open:hidden">Show the full post</span>
            </summary>
          </details>
        ) : (
          <blockquote className="mt-4 border-l-2 border-border pl-4 text-[15px] break-words whitespace-pre-line">{c.post.text}</blockquote>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <CoinTag imageUrl={c.coinImageUrl} symbol={c.symbol} onchain={onchain} />
          <DirectionChip direction={c.direction} />
          <span className="text-sm text-ink-3">{c.directionSource === "demo" ? "Synthetic demo call" : "Coin and direction read from the text by the classifier"}</span>
        </div>
        {c.coinAddress ? (
          <p className="mt-3 text-sm text-ink-3">
            Token address <code className="font-mono break-all" title={c.coinAddress}>{shortAddress(c.coinAddress)}</code> on Solana.{" "}
            {lookup ? (
              <TextLink href={lookup} external>
                Look it up
              </TextLink>
            ) : null}
          </p>
        ) : null}
        {c.post.source !== "demo" ? (
          <p className="mt-3 text-sm text-ink-3">
            Read by our server from {c.post.readFrom ? READ_FROM[c.post.readFrom] : "X"} when its link was {c.post.source === "seed" ? "loaded" : "checked"}. Author, text and time come from X, not from whoever pasted the link; the time is exact.
          </p>
        ) : null}
        {!isDemo ? (
          <p className="mt-3 text-sm">
            <TextLink href={xPostUrl(handle, c.postId)} external>
              Original post on X
            </TextLink>
          </p>
        ) : null}
      </Card>

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-bold">Verdict when posted</h2>
          <div className="mt-2">
            <VerdictChip verdict={c.verdictRow?.label ?? null} />
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-2">
            {reasons.length > 0 ? reasons.map((r) => <li key={r}>{REASON_TEXT[r] ?? r}</li>) : <li>No verdict was recorded for this call.</li>}
          </ul>
          <p className="mt-3 text-sm text-ink-3">Issued from the author's record as it stood at the time, by fixed rules. No model chose this label.</p>
          <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-ink-3">Move in the hour before</dt>
            <dd className="text-right">
              <Change value={c.call.drift1hPct} />
            </dd>
            <dt className="text-ink-3">Move in the 24h before</dt>
            <dd className="text-right">
              <Change value={c.call.drift24hPct} />
            </dd>
            {c.post.specificity !== null ? (
              <>
                <dt className="text-ink-3">Specificity (0–3)</dt>
                <dd className="text-right">{c.post.specificity.toFixed(1)}</dd>
              </>
            ) : null}
            {c.post.callProbability !== null ? (
              <>
                <dt className="text-ink-3">Call probability</dt>
                <dd className="text-right">{c.post.callProbability.toFixed(2)}</dd>
              </>
            ) : null}
          </dl>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-bold">What happened</h2>
          <p className="num mt-2 text-sm text-ink-2">
            Price at post: <strong className="text-ink">{usd(c.call.entryPrice)}</strong>
            {c.call.entryPriceAt ? <span className="text-ink-3"> (price point at {utc(c.call.entryPriceAt)})</span> : <span className="text-ink-3"> (no price close enough to the post time)</span>}
          </p>
          <p className="mt-1 text-sm text-ink-3">
            {onchain
              ? "Priced from one-minute candles of this token's most liquid Solana pool, so every horizon is graded."
              : `Priced from CoinGecko's hourly history for listed coins: each price is the hourly point nearest the wanted time (within ${Math.round(PRICING.coingecko.toleranceMs / 60_000)} minutes), which is too coarse to grade the 1-hour horizon.`}
          </p>
          <table className="data-table mt-2">
            <thead>
              <tr>
                <th scope="col">After</th>
                <th scope="col" className="r">
                  Price
                </th>
                <th scope="col" className="r">
                  For the call
                </th>
                <th scope="col" className="r">
                  vs BTC
                </th>
                <th scope="col" className="r">
                  Outcome
                </th>
              </tr>
            </thead>
            <tbody>
              {HORIZONS.map((h) => {
                const o = c.outcomes.find((x) => x.horizon === h.key);
                return (
                  <tr key={h.key}>
                    <th scope="row" className="text-left">
                      {h.key}
                    </th>
                    <td className="r">{usd(o?.exitPrice)}</td>
                    <td className="r">
                      <Change value={o?.directionalReturnPct} />
                    </td>
                    <td className="r">
                      <Change value={o?.alphaVsBtcPct} />
                    </td>
                    <td className="r">
                      <ResultChip status={o?.status ?? null} result={o?.result ?? null} />
                    </td>
                  </tr>
                );
              })}
              {now ? (
                <tr>
                  <th scope="row" className="text-left">
                    Now
                  </th>
                  <td className="r font-semibold">{usd(now.priceUsd)}</td>
                  <td className="r">
                    <Change value={sincePostForCall} />
                  </td>
                  <td className="r text-ink-3">–</td>
                  <td className="r text-xs text-ink-3">not a grade</td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {now ? (
            <p className="num mt-3 flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
              {c.symbol} price now: <strong className="text-ink">{usd(now.priceUsd)}</strong>
              <span>
                ({sincePost !== null ? `${sincePost >= 0 ? "up" : "down"} ${Math.abs(sincePost).toFixed(1)}% since the post` : "no price at post"})
              </span>
              <span className="text-ink-3">·</span>
              <span className="inline-flex items-center gap-1">
                so far for this call: <Change value={sincePostForCall} />
              </span>
              <span className="text-xs text-ink-3">
                from CoinGecko&apos;s latest price, as of {utc(now.at)}, refreshed at most every 5 minutes
              </span>
            </p>
          ) : null}
          <p className="mt-3 text-sm text-ink-3">"For the call" is the coin's move in the call's direction (a fall counts as a gain for a bearish call); within ±{GRADING.flatBandPct}% it counts as flat, neither hit nor miss. "vs BTC" subtracts the same stance on Bitcoin over the same window.</p>
        </Card>
      </div>

      {c.proof && !isDemo ? (
        <section aria-labelledby="proof-title" className="mb-6">
          <h2 id="proof-title" className="text-lg font-bold">
            Proof on Solana
          </h2>
          <p className="mt-1 mb-3 max-w-prose text-sm text-ink-2">
            A post can be deleted or edited. This call&apos;s fingerprint can be written to Solana as a memo by any wallet; after that, anyone can show what the post said and what the price was, whatever happens to the post.
          </p>
          <Card className="p-5 text-sm">
            <h3 className="font-bold">Fingerprint</h3>
            <p className="mt-1 font-mono text-xs break-all" data-testid="proof-hash">
              {c.proof.hash}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold text-accent">How to recompute it</summary>
              <p className="mt-2 text-ink-2">It is the SHA-256 of exactly this JSON (no spaces, keys in this order). <code className="font-mono">textSha256</code> is the SHA-256 of the post text as shown above.</p>
              <pre className="mt-2 rounded-lg bg-surface-2 p-3 font-mono text-xs break-all whitespace-pre-wrap" tabIndex={0}>
                {JSON.stringify(c.proof.payload)}
              </pre>
              <p className="mt-2 text-ink-2">
                The memo written to Solana is <code className="font-mono break-all">{proofMemo(c.proof.hash)}</code>
              </p>
            </details>

            <h3 className="mt-5 font-bold">
              Stamps <span className="font-normal text-ink-3">({c.proofs.length})</span>
            </h3>
            {c.proofs.length === 0 ? (
              <p className="mt-1 text-ink-3">Nobody has stamped this call yet.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {c.proofs.map((p) => (
                  <li key={p.id} className="num flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="rounded bg-good-soft px-1.5 py-0.5 text-xs font-semibold text-good">Verified on chain</span>
                    <span>
                      by <code className="font-mono" title={p.signer}>{shortAddress(p.signer)}</code>
                    </span>
                    <span className="text-ink-3">{p.blockTime ? utc(p.blockTime) : "time not reported"} · {p.cluster}</span>
                    {p.hash !== c.proof!.hash ? <span className="rounded bg-warn-soft px-1.5 py-0.5 text-xs font-semibold text-warn">Fingerprint differs from today&apos;s</span> : null}
                    <TextLink href={explorerTxUrl(p.signature, p.cluster)} external>
                      View transaction
                    </TextLink>
                  </li>
                ))}
              </ul>
            )}

            <h3 className="mt-5 mb-2 font-bold">Stamp it yourself</h3>
            <StampButton callId={c.callId} chain={WALLET_CHAINS[cluster]} clusterLabel={cluster === "devnet" ? "devnet" : "mainnet"} />
            <p className="mt-1 text-xs text-ink-3">
              Runs on Solana {cluster}. You pay only the network fee; nothing else is transferred. The same transaction is offered as a Solana Action at <code className="font-mono break-all">{actionPath}</code>, so it also works as a Blink.
            </p>
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="receipts-title">
        <h2 id="receipts-title" className="text-lg font-bold">
          Receipts
        </h2>
        <p className="mt-1 mb-3 max-w-prose text-sm text-ink-2">Every outside request behind the numbers above: reading the post from X, finding its coin and prices on CoinGecko, and the model call that read the text. Run a command with your own key to check it; the hash is the SHA-256 of the response body we received.</p>
        {c.receipts.length === 0 ? (
          <Card className="p-4 text-sm text-ink-3">No receipts are linked to this call.</Card>
        ) : (
          <>
            <p className="num mb-3 text-sm font-semibold text-ink-2">
              {c.receipts.length} {c.receipts.length === 1 ? "request" : "requests"} · {c.receipts.filter((r) => r.provider === "coingecko").length} to the CoinGecko API
            </p>
            <ul className="space-y-3">
              {c.receipts.map((r) => {
                const curl = receiptToCurl(r);
                return (
                  <li key={r.id}>
                    <Card className="p-4 text-sm">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="rounded bg-neutral-soft px-1.5 py-0.5 text-xs font-semibold text-ink-2">{PROVIDER_NAMES[r.provider]}</span>
                        <code className="font-mono font-semibold break-all">{r.endpoint}</code>
                        <span className="num text-ink-3">
                          HTTP {r.httpStatus} · {r.elapsedMs} ms · {utc(r.fetchedAt)}
                        </span>
                        {r.params.demo === "true" ? <span className="rounded bg-warn-soft px-1.5 py-0.5 text-xs font-semibold text-warn">Demo: not a real call</span> : null}
                      </div>
                      {curl ? (
                        <pre className="mt-2 rounded-lg bg-surface-2 p-3 font-mono text-xs break-all whitespace-pre-wrap" tabIndex={0}>
                          {curl}
                        </pre>
                      ) : (
                        <p className="mt-2 text-ink-3">A model call that read the post text. It cannot be replayed from this receipt; its answer is the direction and coin shown above.</p>
                      )}
                      <p className="mt-2 font-mono text-xs break-all text-ink-3">sha256 {r.bodySha256}</p>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
