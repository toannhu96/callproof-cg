import type { ApiReceipt } from "../src";

export interface FakeCall {
  url: URL;
  init: RequestInit | undefined;
}

type Reply = { status?: number; body: unknown } | ((url: URL, init?: RequestInit) => { status?: number; body: unknown });

/** A fetch stand-in that answers by matching the start of the path, and records what was asked. */
export function fakeFetch(routes: Record<string, Reply>) {
  const calls: FakeCall[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const key = Object.keys(routes)
      .sort((a, b) => b.length - a.length)
      .find((prefix) => url.pathname.startsWith(prefix));
    if (!key) return new Response(JSON.stringify({ error: "no route" }), { status: 404 });
    const route = routes[key]!;
    const reply = typeof route === "function" ? route(url, init) : route;
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200 });
  }) as typeof fetch;
  return { fetch: impl, calls };
}

export function receiptLog() {
  const receipts: ApiReceipt[] = [];
  return { receipts, onReceipt: (r: ApiReceipt) => void receipts.push(r) };
}
