"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="py-16 text-center">
      <h1 className="text-[25px] font-bold">Something went wrong loading this page</h1>
      <p className="mt-2 text-ink-2">No figures are shown rather than risk showing wrong ones.</p>
      <button type="button" onClick={reset} className="mt-6 inline-flex h-10 items-center rounded-lg bg-brand px-6 text-sm font-semibold text-white hover:bg-brand-hover">
        Try again
      </button>
    </div>
  );
}
