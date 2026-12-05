import { gradeOnce } from "@tr/db";
import { pricesFactory } from "@/lib/providers";
import { clockOverride, db, isAuthorizedCron } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Grade every call whose horizon has closed, fetching exit prices from CoinGecko history. Called daily. */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    return Response.json({ ok: true, stats: await gradeOnce(await db(), { now: clockOverride(request), prices: pricesFactory() ?? undefined }) });
  } catch (e) {
    console.error("grader failed", e);
    return Response.json({ ok: false, error: "grader failed" }, { status: 500 });
  }
}
