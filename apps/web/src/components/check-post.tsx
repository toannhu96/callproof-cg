"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

type Result =
  | { ok: true; status: "created" | "existing" | "not_a_call" | "pending_classification" | "unknown_coin" | "no_coin"; callId: number | null }
  | { ok: false; message: string };

const EXPLAIN: Record<string, string> = {
  not_a_call: "This post was read and is not a price call, so there is nothing to grade.",
  pending_classification: "This post is saved, but it could not be read for a direction just now. It will be graded once it has been.",
  unknown_coin: "CoinGecko does not track the coin this post names, so it cannot be graded.",
  no_coin: "This post names no coin: no $cashtag and no Solana token address. There is nothing to grade.",
};

/** Paste an X post link; the server reads, prices and grades it. */
export function CheckPost() {
  const router = useRouter();
  const inputId = useId();
  const hintId = useId();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setMessage({ tone: "info", text: "Reading the post and fetching CoinGecko prices…" });
    try {
      const res = await fetch("/api/v1/posts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: url.trim() }) });
      const data = (await res.json()) as Result;
      if (!data.ok) {
        setMessage({ tone: "error", text: data.message });
      } else if (data.callId !== null) {
        setMessage({ tone: "info", text: "Done. Opening the call…" });
        router.push(`/call/${data.callId}`);
        // The figures in the shared header (posts checked, calls, authors) live in the layout,
        // which client navigation does not re-render; refresh so they include this check.
        router.refresh();
        return;
      } else {
        setMessage({ tone: "info", text: EXPLAIN[data.status] ?? "Saved." });
      }
    } catch {
      setMessage({ tone: "error", text: "Could not reach CallProof. Check your connection and try again." });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5" aria-busy={busy}>
      <label htmlFor={inputId} className="block text-base font-bold">
        Check a call
      </label>
      <p id={hintId} className="mt-1 text-sm text-ink-2">
        Paste a link to an X post that names a coin by $cashtag or Solana token address. We read the post, price it with CoinGecko history and grade it at 1 hour, 24 hours and 7 days.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          id={inputId}
          type="text"
          inputMode="url"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="https://x.com/username/status/1234567890123456789"
          aria-describedby={hintId}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-lg border border-transparent bg-neutral-soft px-3 text-base font-medium placeholder:font-normal placeholder:text-ink-3 focus:border-brand focus:bg-surface focus:outline-none sm:text-sm"
        />
        <button type="submit" disabled={busy} className="inline-flex h-10 items-center justify-center rounded-lg bg-brand px-6 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60">
          {busy ? "Checking…" : "Check call"}
        </button>
      </div>
      <p role="status" aria-live="polite" className={`mt-2 min-h-5 text-sm ${message?.tone === "error" ? "text-bad" : "text-ink-2"}`}>
        {message?.text}
      </p>
    </form>
  );
}
