"use client";

import Link from "next/link";
import { useState } from "react";

export interface ScatterPoint {
  id: number;
  name: string;
  likes: number;
  hitRate: number;
  decided: number;
  ranked: boolean;
}

const W = 720;
const H = 380;
const M = { top: 16, right: 20, bottom: 44, left: 68 };

/**
 * Popularity (likes, log scale) against accuracy (hit rate).
 * One axis pair, two series: ranked authors (filled) and authors with too few
 * calls to rank (hollow, muted). The table below the chart is the accessible view.
 */
export function PopularityScatter({ points, measure = "Total likes on the author's calls" }: { points: ScatterPoint[]; measure?: string }) {
  const [active, setActive] = useState<ScatterPoint | null>(null);

  const maxLikes = Math.max(10, ...points.map((p) => p.likes));
  const logMax = Math.log10(maxLikes + 1);
  const x = (likes: number) => M.left + (Math.log10(likes + 1) / logMax) * (W - M.left - M.right);
  const y = (rate: number) => M.top + (1 - rate) * (H - M.top - M.bottom);

  const xTicks = [0, 10, 100, 1000, 10_000, 100_000].filter((t) => t <= maxLikes);
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  // Draw unranked first so ranked marks sit on top.
  const ordered = [...points].sort((a, b) => Number(a.ranked) - Number(b.ranked));

  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Scatter plot of each author's ${measure} against their hit rate. The full data is in the table below.`}>
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} strokeDasharray={t === 0.5 ? undefined : "2 4"} />
            <text x={M.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill="var(--text-3)">
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        <text x={M.left + 6} y={y(0.5) - 6} textAnchor="start" fontSize={12} fill="var(--text-3)">
          coin flip
        </text>
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - M.bottom + 18} textAnchor="middle" fontSize={12} fill="var(--text-3)">
            {t >= 1000 ? `${t / 1000}k` : t}
          </text>
        ))}
        <text x={(M.left + W - M.right) / 2} y={H - 6} textAnchor="middle" fontSize={12} fill="var(--text-2)">
          {measure} (log scale)
        </text>
        <text x={14} y={(M.top + H - M.bottom) / 2} textAnchor="middle" fontSize={12} fill="var(--text-2)" transform={`rotate(-90 14 ${(M.top + H - M.bottom) / 2})`}>
          Hit rate
        </text>

        {ordered.map((p) => {
          const isActive = active?.id === p.id;
          return (
            <g key={p.id}>
              <circle
                cx={x(p.likes)}
                cy={y(p.hitRate)}
                r={isActive ? 7 : 5}
                fill={p.ranked ? "var(--series-1)" : "var(--surface)"}
                stroke={p.ranked ? "var(--surface)" : "var(--series-muted)"}
                strokeWidth={2}
              />
              {/* Larger invisible target so the mark is easy to hit. */}
              <circle
                cx={x(p.likes)}
                cy={y(p.hitRate)}
                r={14}
                fill="transparent"
                tabIndex={0}
                role="img"
                aria-label={`${p.name}: ${Math.round(p.hitRate * 100)}% hit rate over ${p.decided} graded calls, ${measure}: ${p.likes}`}
                onMouseEnter={() => setActive(p)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(p)}
                onBlur={() => setActive(null)}
              />
            </g>
          );
        })}
      </svg>

      {active ? (
        <div
          role="status"
          className="pointer-events-none absolute z-10 w-max max-w-[14rem] rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-lg"
          style={{ left: `${(x(active.likes) / W) * 100}%`, top: `${(y(active.hitRate) / H) * 100}%`, transform: `translate(${x(active.likes) > W * 0.65 ? "calc(-100% - 12px)" : "12px"}, -50%)` }}
        >
          <div className="font-semibold">{active.name}</div>
          <div className="num text-ink-2">
            {Math.round(active.hitRate * 100)}% hit rate ({active.decided} graded)
          </div>
          <div className="num text-ink-2">
            {measure}: {active.likes.toLocaleString("en-US")}
          </div>
          {!active.ranked ? <div className="text-ink-3">Too few calls to rank</div> : null}
        </div>
      ) : null}

      <figcaption className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true">
            <circle cx="6" cy="6" r="5" fill="var(--series-1)" />
          </svg>
          Ranked author (10 or more graded calls)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true">
            <circle cx="6" cy="6" r="4" fill="var(--surface)" stroke="var(--series-muted)" strokeWidth="2" />
          </svg>
          Too few calls to rank
        </span>
        <Link href="#leaderboard-table" className="ml-auto font-semibold text-accent hover:underline">
          View as table
        </Link>
      </figcaption>
    </figure>
  );
}
