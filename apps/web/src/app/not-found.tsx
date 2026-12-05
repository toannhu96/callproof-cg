import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-[25px] font-bold">Page not found</h1>
      <p className="mt-2 text-ink-2">That author or call is not in the record.</p>
      <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-lg bg-brand px-6 text-sm font-semibold text-white hover:bg-brand-hover">
        Back to the feed
      </Link>
    </div>
  );
}
