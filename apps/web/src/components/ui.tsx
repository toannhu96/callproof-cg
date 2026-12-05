import Link from "next/link";
import type { ReactNode } from "react";
import { timeAgo, utc } from "@/lib/format";

/* Icons are inline SVG so no icon font or extra request is needed. */
const paths = {
  up: "M12 19V5m0 0l-6 6m6-6l6 6",
  down: "M12 5v14m0 0l6-6m-6 6l-6-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  minus: "M5 12h14",
  clock: "M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  question: "M9.5 9a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.5M12 17h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  swap: "M7 7h11m0 0l-3-3m3 3l-3 3M17 17H6m0 0l3 3m-3-3l3-3",
  external: "M14 5h5v5m0-5l-8 8M10 7H6a1 1 0 00-1 1v10a1 1 0 001 1h10a1 1 0 001-1v-4",
} as const;

/** A filled triangle before every change: up or down at a glance. */
export function Caret({ up, className = "size-2.5" }: { up: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 10 10" className={className} fill="currentColor" aria-hidden="true">
      <path d={up ? "M5 1.5l4.2 6.5H.8z" : "M5 8.5L.8 2h8.4z"} />
    </svg>
  );
}

/**
 * A percentage change: caret and colour, green up, red down. The sign is kept in the text for screen readers and for copying.
 */
export function Change({ value, digits = 1, suffix }: { value: number | null | undefined; digits?: number; suffix?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="text-ink-3">–</span>;
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return <span className="num text-ink-2">0.{"0".repeat(digits)}%{suffix ? ` ${suffix}` : ""}</span>;
  const up = rounded > 0;
  return (
    <span className={`num inline-flex items-center gap-1 font-semibold whitespace-nowrap ${up ? "text-good" : "text-bad"}`}>
      <Caret up={up} />
      <span>
        <span className="sr-only">{up ? "+" : "−"}</span>
        {Math.abs(rounded).toFixed(digits)}%{suffix ? ` ${suffix}` : ""}
      </span>
    </span>
  );
}

export function Icon({ name, className = "size-3.5" }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

const chip = "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap";

/** Direction is always icon + word, never colour alone. */
export function DirectionChip({ direction }: { direction: "bullish" | "bearish" }) {
  return direction === "bullish" ? (
    <span className={`${chip} bg-good-soft text-good`}>
      <Caret up /> Bullish
    </span>
  ) : (
    <span className={`${chip} bg-bad-soft text-bad`}>
      <Caret up={false} /> Bearish
    </span>
  );
}

const VERDICTS = {
  FOLLOW: { label: "Follow", icon: "check", cls: "bg-good-soft text-good", hint: "Reliable track record, and this call is not late or vague." },
  SKIP: { label: "Skip", icon: "minus", cls: "bg-neutral-soft text-ink-2", hint: "Nothing here justifies acting on this call." },
  FADE: { label: "Fade", icon: "swap", cls: "bg-bad-soft text-bad", hint: "This author has been reliably wrong." },
  NO_RECORD: { label: "No record", icon: "question", cls: "bg-neutral-soft text-ink-3", hint: "No graded calls from this author yet." },
} as const;

export function VerdictChip({ verdict }: { verdict: keyof typeof VERDICTS | null }) {
  const v = VERDICTS[verdict ?? "NO_RECORD"];
  return (
    <span className={`${chip} ${v.cls}`} title={v.hint}>
      <Icon name={v.icon} /> {v.label}
    </span>
  );
}

export function ResultChip({ status, result }: { status: "graded" | "missing" | "skipped" | null; result: "hit" | "miss" | "flat" | null }) {
  if (status === "skipped")
    return (
      <span className={`${chip} bg-neutral-soft text-ink-3`} title="This coin's price history is hourly, which is too coarse to grade this horizon.">
        <Icon name="minus" /> Not graded
      </span>
    );
  if (status === null)
    return (
      <span className={`${chip} bg-neutral-soft text-ink-3`}>
        <Icon name="clock" /> Open
      </span>
    );
  if (status === "missing")
    return (
      <span className={`${chip} bg-warn-soft text-warn`} title="No price was recorded close enough to grade this call.">
        <Icon name="question" /> No price
      </span>
    );
  if (result === "hit")
    return (
      <span className={`${chip} bg-good-soft text-good`}>
        <Icon name="check" /> Hit
      </span>
    );
  if (result === "miss")
    return (
      <span className={`${chip} bg-bad-soft text-bad`}>
        <Icon name="x" /> Miss
      </span>
    );
  return (
    <span className={`${chip} bg-neutral-soft text-ink-2`} title="The price barely moved; counted as neither hit nor miss.">
      <Icon name="minus" /> Flat
    </span>
  );
}

/**
 * Relative time with the UTC timestamp on hover. A time known only within a
 * window is marked with "~".
 */
export function Time({ date, errorMs = 0 }: { date: Date; errorMs?: number }) {
  const approx = errorMs >= 60_000;
  const window = approx ? ` (±${errorMs >= 3_600_000 ? `${Math.round(errorMs / 3_600_000)}h` : `${Math.round(errorMs / 60_000)}m`})` : "";
  return (
    <time dateTime={date.toISOString()} title={`${approx ? "About " : ""}${utc(date)}${window}`} className="text-ink-3">
      {approx ? "~" : ""}
      {timeAgo(date)}
    </time>
  );
}

/** Hosts images are loaded from: X avatars, and coin logos from CoinGecko and GeckoTerminal. */
const IMAGE_HOSTS = /^https:\/\/(pbs\.twimg\.com|abs\.twimg\.com|coin-images\.coingecko\.com|assets\.coingecko\.com|assets\.geckoterminal\.com)\//;

export function isAllowedImage(src: string | null | undefined): src is string {
  return typeof src === "string" && IMAGE_HOSTS.test(src);
}

export function Avatar({ name, src, size = 36 }: { name: string; src?: string | null; size?: number }) {
  // The author's X avatar when the post gave one; otherwise an initial, so nothing is requested.
  if (isAllowedImage(src)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="shrink-0 rounded-full bg-surface-2 object-cover" style={{ width: size, height: size }} />;
  }
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.42, background: `oklch(0.55 0.11 ${hue})` }}
    >
      {name.replace(/^demo_/, "").charAt(0).toUpperCase()}
    </span>
  );
}

/** A coin: its logo as CoinGecko serves it, then the symbol. Solana tokens priced from a pool are marked. */
export function CoinTag({ imageUrl, symbol, onchain = false, size = 18 }: { imageUrl?: string | null; symbol: string; onchain?: boolean; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap">
      {isAllowedImage(imageUrl) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="rounded-full" style={{ width: size, height: size }} />
      ) : null}
      {symbol}
      {onchain ? (
        <span className="rounded bg-neutral-soft px-1 py-px text-[10px] font-semibold tracking-wide text-ink-3 uppercase" title="A Solana token, priced from its most liquid pool">
          Solana
        </span>
      ) : null}
    </span>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-border bg-surface shadow-card ${className}`}>{children}</div>;
}

/** A figure tile: one number with its label. */
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2 p-4">
      <div className="text-[13px] font-medium text-ink-2">{label}</div>
      <div className="num mt-1 text-xl font-bold">{value}</div>
      {sub ? <div className="mt-0.5 text-xs text-ink-3">{sub}</div> : null}
    </div>
  );
}

/** Pill tabs for filters. */
export function Pills({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${item.active ? "bg-accent-soft text-accent-strong" : "text-ink-2 hover:bg-neutral-soft hover:text-ink"}`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export const buttonPrimary = "inline-flex h-10 items-center justify-center rounded-lg bg-brand px-6 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60";
export const buttonSecondary = "inline-flex h-10 items-center justify-center rounded-lg bg-neutral-soft px-4 text-sm font-semibold text-ink hover:bg-border-strong";

/** A hit rate with its sample size always attached; thin samples are visibly muted. */
export function HitRate({ hits, decided, minForConfidence = 10 }: { hits: number; decided: number; minForConfidence?: number }) {
  if (decided === 0) return <span className="text-ink-3">No graded calls</span>;
  const thin = decided < minForConfidence;
  return (
    <span className={thin ? "text-ink-3" : "text-ink"} title={thin ? `Only ${decided} graded calls: too few to rank.` : undefined}>
      <span className="num font-semibold">{Math.round((hits / decided) * 100)}%</span>{" "}
      <span className="num text-ink-3">
        ({hits}/{decided})
      </span>
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-8 text-center">
      <h2 className="text-base font-bold">{title}</h2>
      <div className="mx-auto mt-2 max-w-prose text-sm text-ink-2">{children}</div>
    </Card>
  );
}

export function PageHeader({ title, lead }: { title: string; lead?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="text-[25px] leading-tight font-bold">{title}</h1>
      {lead ? <p className="mt-2 max-w-prose text-sm text-ink-2">{lead}</p> : null}
    </header>
  );
}

export function TextLink({ href, children, external }: { href: string; children: ReactNode; external?: boolean }) {
  const cls = "font-semibold text-accent hover:underline";
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${cls} inline-flex items-center gap-1`}>
      {children}
      <Icon name="external" className="size-3" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}
