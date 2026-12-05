import "server-only";
import { timingSafeEqual } from "node:crypto";
import { getDb } from "@tr/db";

export async function db() {
  return (await getDb()).db;
}

/**
 * Cron routes accept Vercel Cron's `Authorization: Bearer <CRON_SECRET>` only.
 * With no secret configured the routes are closed, never open.
 */
export function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const ALLOWED_ORIGINS = new Set([process.env.NEXT_PUBLIC_SITE_URL ?? ""].filter(Boolean));

/** CORS: the public read API answers any GET; only our own site gets an Allow-Origin header. */
export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  return {
    ...(ALLOWED_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

/** Public, short-lived caching so repeated reads hit the CDN, not the database. */
export const PUBLIC_CACHE = "public, s-maxage=60, stale-while-revalidate=300";

export function json(data: unknown, request: Request, init: { status?: number; cache?: string } = {}) {
  return Response.json(data, { status: init.status ?? 200, headers: { ...corsHeaders(request), "Cache-Control": init.cache ?? PUBLIC_CACHE } });
}

/**
 * Small in-memory token bucket per IP. It limits bursts from one instance;
 * the CDN cache in front of these routes absorbs ordinary load.
 */
const buckets = new Map<string, { tokens: number; at: number }>();
const MAX_BUCKETS = 5000;
const BUCKET_IDLE_MS = 10 * 60_000;

/**
 * The caller's address as the hosting proxy reports it. `x-real-ip` and the
 * LAST hop of `x-forwarded-for` are written by the proxy; earlier hops are
 * whatever the client sent, so they are not trusted.
 */
function clientIp(request: Request): string {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

/** Drop buckets idle long enough to be full again; never wipe active callers' counters. */
function evictIdle(now: number) {
  for (const [key, bucket] of buckets) if (now - bucket.at > BUCKET_IDLE_MS) buckets.delete(key);
}

export function rateLimited(request: Request, perMinute = 120): boolean {
  const ip = clientIp(request);
  const now = Date.now();
  const bucket = buckets.get(ip) ?? { tokens: perMinute, at: now };
  bucket.tokens = Math.min(perMinute, bucket.tokens + ((now - bucket.at) / 60_000) * perMinute);
  bucket.at = now;
  if (bucket.tokens < 1) {
    buckets.set(ip, bucket);
    return true;
  }
  bucket.tokens -= 1;
  buckets.set(ip, bucket);
  if (buckets.size > MAX_BUCKETS) evictIdle(now);
  return false;
}

/**
 * End-to-end tests only: lets a cron call say what time it is, so the suite can
 * record, wait an "hour" and grade in seconds. Off unless TR_ALLOW_CLOCK_OVERRIDE=1,
 * and cron routes still require CRON_SECRET. Never set this in production.
 */
export function clockOverride(request: Request): Date | undefined {
  if (process.env.TR_ALLOW_CLOCK_OVERRIDE !== "1") return undefined;
  const raw = new URL(request.url).searchParams.get("now");
  if (!raw) return undefined;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
