import type { Metadata } from "next";
import Link from "next/link";
import { HORIZONS, LEADERBOARD, PRIMARY_HORIZON, type HorizonKey } from "@tr/core";
import { getLeaderboard, reachMeasure } from "@tr/db";
import { PopularityScatter } from "@/components/scatter";
import { Avatar, Card, Change, EmptyState, PageHeader, Pills } from "@/components/ui";
import { compact, pct } from "@/lib/format";
import { db } from "@/lib/server";

export const metadata: Metadata = { title: "Leaderboard", description: "X authors ranked by how often their price calls were right, not by reach." };

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ horizon?: string }> }) {
  const params = await searchParams;
  const horizon: HorizonKey = HORIZONS.find((h) => h.key === params.horizon)?.key ?? PRIMARY_HORIZON;
  const rows = await getLeaderboard(await db(), horizon);
  const withRate = rows.filter((r) => r.hitRate !== null);
  const ranked = rows.filter((r) => r.ranked);
  const measure = reachMeasure(rows);
  const reachLabel = measure === "followers" ? "Followers" : "Likes";
  const reach = (r: (typeof rows)[number]) => (measure === "followers" ? (r.followers ?? 0) : r.totalLikes);

  return (
    <>
      <PageHeader
        title={`${measure === "followers" ? "Most followed" : "Most liked"} vs most right`}
        lead={`Authors ranked by the lower bound of their hit rate, so a long, consistent record beats a short lucky one. An author needs ${LEADERBOARD.minGradedCalls} graded calls to be ranked.${measure === "likes" ? " Follower counts are only known for posts read through the X API, so reach is shown as likes on each author's calls." : ""}`}
      />

      <div className="mb-6">
        <Pills label="Grading horizon" items={HORIZONS.map((h) => ({ href: h.key === PRIMARY_HORIZON ? "/leaderboard" : `/leaderboard?horizon=${h.key}`, label: `After ${h.key}`, active: h.key === horizon }))} />
      </div>

      {withRate.length === 0 ? (
        <EmptyState title="No graded calls at this horizon yet">
          <p>A call is graded once its {horizon} window has closed. Check back after the first windows close.</p>
        </EmptyState>
      ) : (
        <>
          {ranked.length >= 3 ? (
          <Card className="mb-8 p-4">
              <h2 className="mb-1 text-base font-bold">Does popularity track accuracy?</h2>
              <p className="mb-3 text-sm text-ink-2">Each dot is one author. If reach went with accuracy, dots would rise to the right.</p>
              <PopularityScatter
                measure={measure === "followers" ? "Followers on X" : "Total likes on the author's calls"}
                points={withRate.map((r) => ({ id: r.authorId, name: r.handle ?? r.nickname, likes: reach(r), hitRate: r.hitRate!, decided: r.hits + r.misses, ranked: r.ranked }))}
              />
            </Card>
          ) : (
            <p className="mb-6 max-w-prose rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
              The popularity-versus-accuracy chart appears once at least three authors are ranked. Until then, each author&apos;s plausible range below shows how little a short record proves.
            </p>
          )}

          <h2 id="leaderboard-table" className="mb-3 scroll-mt-4 text-lg font-bold">
            {ranked.length} ranked {ranked.length === 1 ? "author" : "authors"}, {rows.length - ranked.length} not yet ranked
          </h2>
          <Card className="overflow-x-auto">
            <table className="data-table min-w-[44rem]">
              <caption className="sr-only">Authors ordered by the lower bound of their hit rate at the {horizon} horizon.</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Author</th>
                  <th scope="col" className="r">
                    Hit rate
                  </th>
                  <th scope="col" className="r" title="95% Wilson interval: the range the true hit rate plausibly lies in.">
                    Plausible range
                  </th>
                  <th scope="col" className="r">
                    Graded
                  </th>
                  <th scope="col" className="r" title="Average result of following the call, minus the same stance on Bitcoin.">
                    Avg vs BTC
                  </th>
                  <th scope="col" className="r">
                    {reachLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.authorId} className={r.ranked ? "" : "text-ink-3"}>
                    <td>{r.ranked ? i + 1 : <span title="Too few graded calls to rank">–</span>}</td>
                    <th scope="row" className="text-left">
                      <Link href={`/author/${r.authorId}`} className="inline-flex items-center gap-2 font-semibold text-ink hover:text-accent">
                        <Avatar name={r.nickname} src={r.avatarUrl} size={24} />
                        {r.displayName ?? r.handle ?? r.nickname}
                        {r.displayName ? <span className="font-medium text-ink-3">@{r.handle ?? r.nickname}</span> : null}
                      </Link>
                    </th>
                    <td className="r font-semibold">{pct(r.hitRate)}</td>
                    <td className="r">{r.wilsonLower !== null && r.wilsonUpper !== null ? `${pct(r.wilsonLower)}–${pct(r.wilsonUpper)}` : "–"}</td>
                    <td className="r">
                      {r.hits}/{r.hits + r.misses}
                    </td>
                    <td className="r">
                      <Change value={r.meanAlphaPct} />
                    </td>
                    <td className="r">{compact(reach(r))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </>
  );
}
