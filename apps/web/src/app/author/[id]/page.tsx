import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HORIZONS, LEADERBOARD } from "@tr/core";
import { getAuthor, getAuthorCalls } from "@tr/db";
import { CallCard } from "@/components/call-card";
import { Avatar, Card, Change, EmptyState, HitRate, Stat, TextLink } from "@/components/ui";
import { compact, pct, xProfileUrl } from "@/lib/format";
import { pricesNow } from "@/lib/prices";
import { db } from "@/lib/server";

async function load(idParam: string) {
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) return null;
  return getAuthor(await db(), id);
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const data = await load((await params).id);
  // Raised here, before streaming starts, so the response status is a real 404.
  if (!data) notFound();
  const name = data.author.handle ?? data.author.nickname;
  return { title: `@${name}`, description: `Graded record of the price calls @${name} made on X.` };
}

export default async function AuthorPage({ params }: { params: Promise<{ id: string }> }) {
  const data = await load((await params).id);
  if (!data) notFound();
  const { author, stats, byCoin } = data;
  const calls = await getAuthorCalls(await db(), author.id, 50);
  const now = await pricesNow(calls.slice(0, 20).map((c) => c.coinId));
  const handle = author.handle ?? author.nickname;
  const primary = stats.find((s) => s.horizon === "24h");
  const decided = (primary?.hits ?? 0) + (primary?.misses ?? 0);
  const ranked = decided >= LEADERBOARD.minGradedCalls;

  return (
    <>
      <header className="mb-6 flex items-center gap-4">
        <Avatar name={author.nickname} src={author.avatarUrl} size={64} />
        <div className="min-w-0">
          <h1 className="truncate text-[25px] leading-tight font-bold">{author.displayName ?? `@${handle}`}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
            {author.displayName ? <span>@{handle}</span> : null}
            {author.followers !== null ? <span className="num">{compact(author.followers)} followers on X</span> : null}
            <TextLink href={xProfileUrl(handle)} external>
              Profile on X
            </TextLink>
          </p>
        </div>
      </header>

      {!ranked ? (
        <p className="mb-4 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">
          {decided === 0 ? "None of this author's calls has been graded yet." : `Only ${decided} graded ${decided === 1 ? "call" : "calls"}: fewer than the ${LEADERBOARD.minGradedCalls} needed to rank. Treat the hit rate as provisional.`}
        </p>
      ) : null}

      <section aria-label="Record after 24 hours" className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Hit rate (24h)" value={pct(primary?.hitRate)} sub={`${primary?.hits ?? 0} of ${decided} graded`} />
        <Stat label="Plausible range" value={primary?.wilsonLower != null && primary.wilsonUpper != null ? `${pct(primary.wilsonLower)}–${pct(primary.wilsonUpper)}` : "–"} sub="95% interval" />
        <Stat label="Avg vs BTC" value={<Change value={primary?.meanAlphaPct} />} sub="per call, 24h" />
        <Stat label="Likes on calls" value={compact(primary?.totalLikes ?? 0)} sub={`${primary?.totalCalls ?? calls.length} calls`} />
      </section>

      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-1 text-base font-bold">By horizon</h2>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">After</th>
                <th scope="col" className="r">
                  Hit rate
                </th>
                <th scope="col" className="r">
                  Avg result
                </th>
              </tr>
            </thead>
            <tbody>
              {HORIZONS.map((h) => {
                const s = stats.find((x) => x.horizon === h.key);
                return (
                  <tr key={h.key}>
                    <th scope="row" className="text-left">
                      {h.key}
                    </th>
                    <td className="r">
                      <HitRate hits={s?.hits ?? 0} decided={(s?.hits ?? 0) + (s?.misses ?? 0)} />
                    </td>
                    <td className="r">
                      <Change value={s?.meanReturnPct} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <Card className="p-4">
          <h2 className="mb-1 text-base font-bold">By coin (24h)</h2>
          {byCoin.length === 0 ? (
            <p className="text-sm text-ink-3">No graded calls yet.</p>
          ) : (
            <table className="data-table">
              <tbody>
                {byCoin
                  .sort((a, b) => b.hits + b.misses - (a.hits + a.misses))
                  .slice(0, 6)
                  .map((c) => (
                    <tr key={c.symbol}>
                      <th scope="row" className="text-left">
                        {c.symbol}
                      </th>
                      <td className="r">
                        <HitRate hits={c.hits} decided={c.hits + c.misses} minForConfidence={5} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <h2 className="mb-3 text-lg font-bold">Call ledger</h2>
      {calls.length === 0 ? (
        <EmptyState title="No calls recorded">
          <p>This author has posts on record, but none was read as a price call.</p>
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {calls.map((item) => (
            <li key={item.callId}>
              <CallCard item={item} showAuthor={false} now={now.get(item.coinId)} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
