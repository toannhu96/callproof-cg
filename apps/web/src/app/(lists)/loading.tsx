// Skeleton for the feed and leaderboard only. Detail routes have no loading boundary on
// purpose: a missing author or call must answer with a real HTTP 404, which a streamed
// skeleton would turn into a 200.
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <span className="sr-only">Loading…</span>
      <div className="skeleton h-9 w-2/3" />
      <div className="skeleton h-5 w-full max-w-prose" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton h-20" />
        ))}
      </div>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="skeleton h-32" />
      ))}
    </div>
  );
}
