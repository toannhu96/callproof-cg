import { getAuthor } from "@tr/db";
import { corsHeaders, db, json, rateLimited } from "@/lib/server";

export const dynamic = "force-dynamic";

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

/** One author by numeric id or by X username (any casing). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (rateLimited(request)) return json({ error: "rate_limited" }, request, { status: 429, cache: "no-store" });
  const raw = decodeURIComponent((await params).id).slice(0, 120);
  const data = await getAuthor(await db(), /^\d+$/.test(raw) ? Number(raw) : raw);
  if (!data) return json({ error: "not_found" }, request, { status: 404, cache: "no-store" });
  return json({ id: data.author.id, handle: data.author.handle ?? data.author.nickname, nickname: data.author.nickname, followers: data.author.followers, stats: data.stats, byCoin: data.byCoin }, request);
}
