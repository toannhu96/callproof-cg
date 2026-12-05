import { getCall } from "@tr/db";
import { corsHeaders, db, json, rateLimited } from "@/lib/server";

export const dynamic = "force-dynamic";

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (rateLimited(request)) return json({ error: "rate_limited" }, request, { status: 429, cache: "no-store" });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: "invalid_id" }, request, { status: 400, cache: "no-store" });
  const c = await getCall(await db(), id);
  if (!c) return json({ error: "not_found" }, request, { status: 404, cache: "no-store" });
  return json(
    {
      id: c.callId,
      postId: c.postId,
      author: { id: c.authorId, handle: c.handle ?? c.nickname, nickname: c.nickname },
      coin: { id: c.coinId, symbol: c.symbol, source: c.coinSource, address: c.coinAddress, coingeckoId: c.coingeckoId },
      direction: c.direction,
      directionSource: c.directionSource,
      postTime: c.postTime,
      entryPrice: c.call.entryPrice,
      verdict: c.verdictRow ? { label: c.verdictRow.label, reasons: c.verdictRow.reasons } : null,
      outcomes: c.outcomes,
      receipts: c.receipts.map((r) => ({ provider: r.provider, endpoint: r.endpoint, params: r.params, httpStatus: r.httpStatus, bodySha256: r.bodySha256, fetchedAt: r.fetchedAt })),
      proofs: c.proofs.map((p) => ({ hash: p.hash, signature: p.signature, signer: p.signer, cluster: p.cluster, slot: p.slot, blockTime: p.blockTime })),
    },
    request,
  );
}
