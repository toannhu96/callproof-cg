import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Bricolage_Grotesque, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { getDataMode, getOverview } from "@tr/db";
import { ThemeToggle, themeBootScript } from "@/components/theme-toggle";
import { db } from "@/lib/server";
import { compact } from "@/lib/format";
import "./globals.css";

// Two families only: a grotesk with some character for text and headings, and a mono for every figure,
// so the site reads like a ledger. Both are self-hosted by Next at build time: the browser never calls Google.
const sans = Bricolage_Grotesque({ subsets: ["latin"], display: "swap", variable: "--font-text" });
const mono = JetBrains_Mono({ subsets: ["latin"], display: "swap", variable: "--font-figures" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "CallProof — proof for every crypto call", template: "%s · CallProof" },
  description: "Paste an X post link and see whether the call was right: graded against CoinGecko prices, with hit rates per author, the API call behind every number, and a fingerprint anyone can stamp on Solana.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#12140f" }, { color: "#f7f3ea" }] };

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/", label: "Feed" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/methodology", label: "Methodology" },
  { href: "/judge", label: "Verify it" },
];

async function DataBanner() {
  let mode: Awaited<ReturnType<typeof getDataMode>>;
  try {
    mode = await getDataMode(await db());
  } catch {
    return (
      <div role="alert" className="bg-bad-soft px-4 py-2 text-center text-sm font-medium text-bad">
        The database is unreachable. Figures cannot be shown right now.
      </div>
    );
  }
  if (mode !== "demo") return null;
  return (
    <div role="status" className="bg-warn-soft px-4 py-2 text-center text-sm font-medium text-warn">
      Demo data: authors and prices on this page are synthetic and say nothing about real people or markets.
    </div>
  );
}

/** The thin figures strip above the header: the ledger's running totals. */
async function StatsStrip() {
  let o: Awaited<ReturnType<typeof getOverview>>;
  try {
    o = await getOverview(await db());
  } catch {
    return null;
  }
  const items = [
    ["Posts checked", o.posts],
    ["Calls", o.calls],
    ["Graded (24h)", o.graded],
    ["Authors", o.authors],
  ] as const;
  return (
    <aside aria-label="At a glance" className="border-b border-border">
      <dl className="num mx-auto flex max-w-6xl gap-x-5 overflow-x-auto px-4 py-2 text-[11px] font-medium whitespace-nowrap text-ink-2">
        {items.map(([label, value]) => (
          <div key={label} className="flex gap-1">
            <dt>{label}:</dt>
            <dd className="font-semibold text-accent">{compact(value)}</dd>
          </div>
        ))}
        <div className="ml-auto hidden gap-1 sm:flex">
          <dt>Prices:</dt>
          <dd className="font-semibold text-accent">CoinGecko API</dd>
        </div>
      </dl>
    </aside>
  );
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <DataBanner />
        <StatsStrip />
        <header className="border-b border-border bg-bg">
          {/* One nav for every width: beside the logo on wide screens, a scrollable second row on narrow ones. */}
          <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
            <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight" aria-label="CallProof: proof for every crypto call">
              {/* The mark: a "C" ring for the call, with a check breaking out of it for the proof. */}
              <svg viewBox="0 0 32 32" className="size-7" fill="none" strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path className="stroke-brand" d="M26.2 9.2A12 12 0 1 0 28 16" />
                <path className="stroke-good-vivid" d="M10.5 15.5l4.6 4.8L28.5 5.5" />
              </svg>
              <span>
                CallProof
                <span className="ml-2 hidden text-xs font-medium tracking-normal text-ink-3 lg:inline">Proof for every crypto call</span>
              </span>
            </Link>
            <nav aria-label="Main" className="order-last -mx-2 flex w-[calc(100%+1rem)] items-center gap-1 overflow-x-auto sm:order-none sm:mx-0 sm:mr-auto sm:w-auto">
              {NAV.map((item) => (
                <Link key={item.href} href={item.href} className="rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap text-ink hover:text-accent">
                  {item.label}
                </Link>
              ))}
            </nav>
            <span className="ml-auto sm:ml-0">
              <ThemeToggle />
            </span>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-6">
          {children}
        </main>
        <footer className="mt-8 border-t border-border bg-surface-2">
          <div className="mx-auto max-w-6xl space-y-1 px-4 py-6 text-xs text-ink-3">
            <p>
              Price data by{" "}
              <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-strong hover:underline">
                CoinGecko
              </a>
              . On-chain data provided by{" "}
              <a href="https://www.geckoterminal.com" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-strong hover:underline">
                GeckoTerminal
              </a>
              .
            </p>
            <p>Built for Long Tail: a CoinGecko API × Superteam Solana hackathon.</p>
            <p>CallProof is an independent project. It is not affiliated with or endorsed by CoinGecko, GeckoTerminal, X or Solana.</p>
            <p>Not financial advice. A past hit rate does not predict future calls.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
