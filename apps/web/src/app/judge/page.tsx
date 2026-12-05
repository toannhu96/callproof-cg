import type { Metadata } from "next";
import { getDataMode, getLatestGradedCallId, getLeaderboard, getOverview, getRecentReceipts } from "@tr/db";
import { receiptToCurl } from "@tr/core";
import { Card, PageHeader, TextLink } from "@/components/ui";
import { timeAgo, utc } from "@/lib/format";
import { db } from "@/lib/server";

export const metadata: Metadata = { title: "Verify it in 60 seconds", description: "A no-login walkthrough for checking this site's claims against X, CoinGecko and Solana yourself." };

const PROVIDER_LABEL = { coingecko: "CoinGecko", x: "X", anthropic: "Anthropic" } as const;

export default async function JudgePage() {
  const d = await db();
  const [mode, overview, gradedCallId, board, receipts] = await Promise.all([getDataMode(d), getOverview(d), getLatestGradedCallId(d), getLeaderboard(d), getRecentReceipts(d, 5)]);
  const topAuthor = board.find((r) => r.ranked);
  const lastRun = overview.lastRun;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

  const steps = [
    {
      title: "Paste an X post link",
      body: (
        <>
          On the <TextLink href="/">home page</TextLink>, paste a link to an X post that names a coin by $cashtag or by Solana token address. Our server reads the post, prices it and grades every horizon that has already passed, so a post more than a day old is graded at once.{" "}
          {lastRun ? (
            <>
              The pipeline last ran <strong className="text-ink">{timeAgo(lastRun.startedAt)}</strong> ({utc(lastRun.startedAt)}). {lastRun.error ? <span className="text-bad">That run ended with an error: {lastRun.error}</span> : null}
            </>
          ) : (
            <>Nothing has been checked against this database yet.</>
          )}
        </>
      ),
    },
    {
      title: "Open a graded call and replay a receipt",
      body: gradedCallId !== null ? (
        <>
          <TextLink href={`/call/${gradedCallId}`}>Call #{gradedCallId}</TextLink> shows the post, the price at post time, the outcome, and a curl command for each request behind it. Run a CoinGecko one with your own <code>COINGECKO_API_KEY</code> and compare the price. Requests to X need no key.
        </>
      ) : (
        <>No call has been graded yet. Do step 1 with a post more than a day old.</>
      ),
    },
    {
      title: "Recompute the fingerprint",
      body: (
        <>
          Each call page shows the exact JSON that is hashed: post id, author, post time, a hash of the text, coin, direction and entry price. Its SHA-256 is the call&apos;s fingerprint. Paste the JSON into <code>shasum -a 256</code> and the result should match.
        </>
      ),
    },
    {
      title: "Check the Solana memo",
      body: (
        <>
          Any wallet can stamp a fingerprint on Solana, from the call page or through the Solana Action at <code>/api/actions/stamp/&lt;call id&gt;</code>. A stamped call links to its transaction: open it in an explorer and read the memo, <code>callproof:v1:&lt;fingerprint&gt;</code>. Our server reads the transaction back from the chain before showing it. The stamp proves what the post said at that time, even if the post is later deleted.
        </>
      ),
    },
    {
      title: "Check an author's arithmetic",
      body: topAuthor ? (
        <>
          <TextLink href={`/author/${topAuthor.authorId}`}>@{topAuthor.handle ?? topAuthor.nickname}</TextLink> is the top-ranked author: {topAuthor.hits} hits in {topAuthor.hits + topAuthor.misses} decided calls. The ledger on that page lists every call, so the count can be checked by hand.
        </>
      ) : (
        <>No author has 10 graded calls yet, so nobody is ranked.</>
      ),
    },
    {
      title: "Read the rules, then query the public API",
      body: (
        <>
          <TextLink href="/methodology">Methodology</TextLink> lists every threshold. The verdict comes from fixed rules; the model only reads post text. No key or login is needed for:
          <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-xs" tabIndex={0}>
            {`curl -s "${site}/api/v1/health"`}
          </pre>
        </>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Verify it in 60 seconds" lead="No login needed. Each step below points at something you can check yourself against X, CoinGecko or Solana." />

      {mode === "demo" ? (
        <p className="mb-6 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">This database holds synthetic demo data, so the receipts below are placeholders and cannot be reproduced against CoinGecko.</p>
      ) : null}

      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={step.title}>
            <Card className="flex gap-4 p-4">
              <span className="num flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-accent-strong" aria-hidden="true">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h2 className="font-bold">{step.title}</h2>
                <div className="mt-1 text-sm text-ink-2">{step.body}</div>
              </div>
            </Card>
          </li>
        ))}
      </ol>

      <h2 className="mt-8 mb-3 text-lg font-bold">Most recent outside requests</h2>
      {receipts.length === 0 ? (
        <Card className="p-4 text-sm text-ink-3">No requests have been logged yet.</Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="data-table min-w-[40rem]">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Request</th>
                <th scope="col">Provider</th>
                <th scope="col" className="r">
                  HTTP
                </th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap text-ink-2">{utc(r.fetchedAt)}</td>
                  <td>
                    {receiptToCurl(r) ? (
                      <code className="font-mono text-xs break-all">{receiptToCurl(r)}</code>
                    ) : (
                      <span className="text-xs text-ink-3">
                        <code className="font-mono">{r.endpoint}</code>: a model call that read post text. Not replayable from the receipt.
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">{PROVIDER_LABEL[r.provider]}</td>
                  <td className="r">{r.httpStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
