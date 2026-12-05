import Link from "next/link";
import { PRIMARY_HORIZON } from "@tr/core";
import { getFeed, getOverview, getPopularityVsAccuracy, getVerdictScorecard } from "@tr/db";
import { CallCard } from "@/components/call-card";
import { CheckPost } from "@/components/check-post";
import { buttonSecondary, Card, Change, EmptyState, PageHeader, Pills, Stat, TextLink, VerdictChip } from "@/components/ui";
import { compact, pct } from "@/lib/format";
import { pricesNow } from "@/lib/prices";
import { db } from "@/lib/server";

const FILTERS = [
  { key: undefined, label: "All calls" },
  { key: "FOLLOW", label: "Follow" },
  { key: "FADE", label: "Fade" },
  { key: "SKIP", label: "Skip" },
] as const;

type VerdictFilter = "FOLLOW" | "SKIP" | "FADE";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ verdict?: string; before?: string }> }) {
  const params = await searchParams;
  const verdict = (["FOLLOW", "SKIP", "FADE"] as const).find((v) => v === params.verdict) as VerdictFilter | undefined;
  const before = Number(params.before) > 0 ? Number(params.before) : undefined;

  const d = await db();
  const [overview, headline, scorecard, feed] = await Promise.all([getOverview(d), getPopularityVsAccuracy(d), getVerdictScorecard(d), getFeed(d, { limit: 20, verdict, before })]);
  const now = await pricesNow(feed.map((f) => f.coinId));

  return (
    <>
      <PageHeader
        title="Who on crypto X is actually right?"
        lead="Price calls from X posts, graded against CoinGecko price history: listed coins by cashtag, Solana tokens by contract address. Followers measure reach. This measures accuracy."
      />

      <section aria-label="Check a call" className="mb-6">
        <CheckPost />
      </section>

      <section aria-label="Headline finding" className="mb-6">
        <Card className="p-5">
          {headline && headline.topByLikes.hitRate !== null && headline.everyoneElse.hitRate !== null ? (
            <>
              <p className="text-[13px] font-semibold text-ink-2">{headline.measure === "followers" ? "Most followed" : "Most liked"} vs most right</p>
              <p className="mt-2 text-lg font-semibold sm:text-xl">
                The {headline.measure === "followers" ? "most-followed" : "most-liked"} fifth of authors were right <strong className="num">{pct(headline.topByLikes.hitRate)}</strong> of the time. Everyone else: <strong className="num">{pct(headline.everyoneElse.hitRate)}</strong>.
              </p>
              <p className="num mt-2 text-sm text-ink-3">
                {headline.topByLikes.decided.toLocaleString("en-US")} graded calls from {headline.topByLikes.authors} authors, against {headline.everyoneElse.decided.toLocaleString("en-US")} from {headline.everyoneElse.authors}. {PRIMARY_HORIZON} horizon.{" "}
                {headline.measure === "likes" ? "Follower counts are only known for posts read through the X API, so reach is measured here by likes on each author's calls. " : null}
                <TextLink href="/leaderboard">See every author</TextLink>
              </p>
            </>
          ) : (
            <>
              <p className="text-[13px] font-semibold text-ink-2">Most followed vs most right</p>
              <p className="mt-2 text-lg font-semibold">Not enough graded calls yet to compare popular authors with everyone else.</p>
              <p className="num mt-2 text-sm text-ink-3">
                {overview.calls.toLocaleString("en-US")} calls found, {overview.graded.toLocaleString("en-US")} graded. A call is graded 24 hours after it is posted, and the comparison needs at least 10 authors with graded calls.
              </p>
            </>
          )}
        </Card>
      </section>

      <section aria-label="Totals" className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Posts checked" value={compact(overview.posts)} />
        <Stat label="Calls found" value={compact(overview.calls)} sub={overview.pendingClassification > 0 ? `${compact(overview.pendingClassification)} posts waiting to be read` : undefined} />
        <Stat label="Calls graded" value={compact(overview.graded)} sub="24h horizon" />
        <Stat label="Authors" value={compact(overview.authors)} />
      </section>

      {scorecard.length > 0 ? (
        <section aria-labelledby="scorecard-title" className="mb-8">
          <h2 id="scorecard-title" className="text-lg font-bold">
            Do our verdicts work?
          </h2>
          <p className="mt-1 mb-3 max-w-prose text-sm text-ink-2">Each verdict is issued when a call is posted, using only what was known then. This is how the calls under each verdict turned out.</p>
          <Card className="overflow-x-auto">
            <table className="data-table min-w-[26rem]">
              <thead>
                <tr>
                  <th scope="col">Verdict</th>
                  <th scope="col" className="r">
                    Hit rate
                  </th>
                  <th scope="col" className="r">
                    Graded calls
                  </th>
                  <th scope="col" className="r">
                    Average result
                  </th>
                </tr>
              </thead>
              <tbody>
                {(["FOLLOW", "SKIP", "FADE", "NO_RECORD"] as const).flatMap((label) => {
                  const row = scorecard.find((r) => r.label === label);
                  if (!row) return [];
                  const decided = row.hits + row.misses;
                  return [
                    <tr key={label}>
                      <th scope="row" className="text-left">
                        <VerdictChip verdict={label} />
                      </th>
                      <td className="r font-semibold">{decided > 0 ? pct(row.hits / decided) : "–"}</td>
                      <td className="r">{decided.toLocaleString("en-US")}</td>
                      <td className="r">
                        <Change value={row.meanReturnPct === null ? null : Number(row.meanReturnPct)} />
                      </td>
                    </tr>,
                  ];
                })}
              </tbody>
            </table>
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="feed-title">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 id="feed-title" className="mr-auto text-lg font-bold">
            Latest calls
          </h2>
          <Pills label="Filter by verdict" items={FILTERS.map((f) => ({ href: f.key ? `/?verdict=${f.key}` : "/", label: f.label, active: verdict === f.key }))} />
        </div>

        {feed.length === 0 ? (
          <EmptyState title={verdict ? "No calls with this verdict yet" : "No calls recorded yet"}>
            {verdict ? (
              <p>Follow and Fade verdicts only appear once an author has at least 10 graded calls.</p>
            ) : (
              <p>Paste an X post link above. Each post checked appears here with its grades.</p>
            )}
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {feed.map((item) => (
              <li key={item.callId}>
                <CallCard item={item} now={now.get(item.coinId)} />
              </li>
            ))}
          </ul>
        )}

        {feed.length === 20 ? (
          <div className="mt-4 text-center">
            <Link href={`/?${new URLSearchParams({ ...(verdict ? { verdict } : {}), before: String(feed.at(-1)!.callId) })}`} className={buttonSecondary}>
              Older calls
            </Link>
          </div>
        ) : null}
      </section>
    </>
  );
}
