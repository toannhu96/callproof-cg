import Link from "next/link";
import type { CurrentPrice, FeedItem } from "@tr/db";
import { excerpt, usd } from "@/lib/format";
import { Avatar, Card, Change, CoinTag, DirectionChip, HitRate, ResultChip, Time, VerdictChip } from "./ui";

/** One call: who said what about which coin, our verdict at the time, and how it turned out. */
export function CallCard({ item, showAuthor = true, now }: { item: FeedItem; showAuthor?: boolean; now?: CurrentPrice }) {
  const decided = (item.authorHits ?? 0) + (item.authorMisses ?? 0);
  const sincePost = now && item.entryPrice ? ((now.priceUsd - item.entryPrice) / item.entryPrice) * 100 : null;
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        {showAuthor ? <Avatar name={item.nickname} src={item.avatarUrl} size={40} /> : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            {showAuthor ? (
              <Link href={`/author/${item.authorId}`} className="truncate font-bold hover:text-accent">
                {item.displayName ?? item.nickname}
              </Link>
            ) : null}
            {showAuthor && item.displayName ? <span className="truncate text-ink-3">@{item.handle ?? item.nickname}</span> : null}
            {showAuthor ? (
              <span className="text-sm">
                <HitRate hits={item.authorHits ?? 0} decided={decided} />
              </span>
            ) : null}
            <span className="ml-auto text-xs">
              <Time date={item.postTime} errorMs={item.timeErrorMs} />
            </span>
          </div>

          <p className="mt-2 text-[15px] break-words">{excerpt(item.text)}</p>

          <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <CoinTag imageUrl={item.coinImageUrl} symbol={item.symbol} onchain={item.coinSource === "onchain"} />
            <DirectionChip direction={item.direction} />
            <span className="text-xs text-ink-3" aria-hidden="true">
              →
            </span>
            <span className="sr-only">Verdict:</span>
            <VerdictChip verdict={item.verdict} />
            <span className="sr-only">Outcome after 24 hours:</span>
            <ResultChip status={item.outcomeStatus} result={item.result} />
            {item.outcomeStatus === "graded" ? <Change value={item.directionalReturnPct} suffix="in 24h" /> : null}
          </div>

          <div className="num mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-[13px] text-ink-2">
            <span>
              Price at post: <strong className="font-semibold text-ink">{usd(item.entryPrice)}</strong>
            </span>
            {now ? (
              <span className="inline-flex items-center gap-1.5">
                Now: <strong className="font-semibold text-ink">{usd(now.priceUsd)}</strong>
                {sincePost !== null ? <Change value={sincePost} /> : null}
              </span>
            ) : null}
            <Link href={`/call/${item.callId}`} className="ml-auto font-semibold text-accent hover:underline">
              See the evidence
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}
