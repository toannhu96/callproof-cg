import { z } from "zod";
import { ProviderError, request, type RawResponse, type ReceiptSink } from "../http";
import { extractCashtags, extractMintAddresses } from "./extract";

/**
 * Reading one X post from its link.
 *
 * Three sources are tried in order, and each HTTP call leaves a receipt:
 *   1. the widget endpoint X's own embeds use (text, exact time, cashtags, author)
 *   2. the documented oEmbed endpoint (text and author; time comes from the post id)
 *   3. the X API, only when a bearer token is configured (adds follower counts)
 */

const SYNDICATION_BASE = "https://cdn.syndication.twimg.com";
const OEMBED_BASE = "https://publish.x.com";
const X_API_BASE = "https://api.x.com";
const POST_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const POST_PATH = /^\/(?:([A-Za-z0-9_]{1,15})|i(?:\/web)?)\/status(?:es)?\/(\d{5,20})(?:\/|$)/;
/** Post ids became time-based ("snowflakes") on 4 Nov 2010; this is their epoch in ms. */
const SNOWFLAKE_EPOCH_MS = 1288834974657n;
const SNOWFLAKE_TIME_SHIFT = 22n;
const FIRST_SNOWFLAKE_ID = 1n << 32n;
const MAX_TEXT_LENGTH = 30_000;

export interface PostRef {
  postId: string;
  /** Null for links of the form /i/status/<id>. */
  handle: string | null;
}

/** The normalized post the pipeline consumes, whichever source it was read from. */
export interface SourcePost {
  postId: string;
  /** X username without the @, in the author's own casing. */
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  /** Only known when the post was read through the X API. */
  followers: number | null;
  postTime: Date;
  text: string;
  /** Upper-cased cashtags in order of appearance. */
  cashtags: string[];
  /** Well-formed Solana addresses found in the text or its links. */
  mintAddresses: string[];
  likes: number;
  readFrom: "syndication" | "oembed" | "api";
}

export class PostReadError extends Error {
  constructor(
    message: string,
    readonly kind: "not_found" | "unavailable",
  ) {
    super(message);
    this.name = "PostReadError";
  }
}

export function parsePostRef(input: string): PostRef | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!POST_HOSTS.has(url.hostname.toLowerCase())) return null;
  const match = POST_PATH.exec(url.pathname);
  if (!match) return null;
  // "/i/status/<id>" names no author. Ids are numbers, so leading zeros are dropped.
  const handle = match[1] && match[1].toLowerCase() !== "i" ? match[1] : null;
  return { postId: BigInt(match[2]!).toString(), handle };
}

export function postUrl(handle: string, postId: string): string {
  return `https://x.com/${handle}/status/${postId}`;
}

/** The creation time encoded in a post id, or null for ids from before Nov 2010. */
export function postTimeFromId(postId: string): Date | null {
  if (!/^\d{1,20}$/.test(postId)) return null;
  const id = BigInt(postId);
  if (id < FIRST_SNOWFLAKE_ID) return null;
  return new Date(Number((id >> SNOWFLAKE_TIME_SHIFT) + SNOWFLAKE_EPOCH_MS));
}

/** The token X's embed script derives from a post id. */
export function syndicationToken(postId: string): string {
  return ((Number(postId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

/* ------------------------------------------------------------------ parsing */

const syndicationSchema = z
  .object({
    __typename: z.string().optional(),
    text: z.string(),
    created_at: z.string(),
    favorite_count: z.number().optional(),
    user: z.object({ screen_name: z.string(), name: z.string().optional(), profile_image_url_https: z.string().optional() }).loose(),
    entities: z
      .object({
        symbols: z.array(z.object({ text: z.string() }).loose()).optional(),
        urls: z.array(z.object({ expanded_url: z.string().optional() }).loose()).optional(),
      })
      .loose()
      .optional(),
    note_tweet: z.unknown().optional(),
  })
  .loose();

const oembedSchema = z.object({ html: z.string(), author_name: z.string().optional(), author_url: z.string() }).loose();

const apiSchema = z
  .object({
    data: z
      .object({
        id: z.string(),
        text: z.string(),
        created_at: z.string(),
        author_id: z.string().optional(),
        public_metrics: z.object({ like_count: z.number().optional() }).loose().optional(),
        note_tweet: z.object({ text: z.string().optional() }).loose().optional(),
        entities: z
          .object({
            cashtags: z.array(z.object({ tag: z.string() }).loose()).optional(),
            urls: z.array(z.object({ expanded_url: z.string().optional() }).loose()).optional(),
          })
          .loose()
          .optional(),
      })
      .loose(),
    includes: z
      .object({
        users: z
          .array(
            z
              .object({
                id: z.string(),
                username: z.string(),
                name: z.string().optional(),
                profile_image_url: z.string().optional(),
                public_metrics: z.object({ followers_count: z.number().optional() }).loose().optional(),
              })
              .loose(),
          )
          .optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…" };

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] !== "#") return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    const code = body[1]!.toLowerCase() === "x" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** The post text inside an oEmbed blockquote: first paragraph, tags dropped, entities decoded. */
export function textFromOembedHtml(html: string): string | null {
  const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  if (!paragraph) return null;
  const withBreaks = paragraph[1]!.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
  return decodeEntities(withBreaks).trim();
}

function longTextOf(note: unknown): string | null {
  const text = (note as { note_tweet_results?: { result?: { text?: unknown } } } | null | undefined)?.note_tweet_results?.result?.text;
  return typeof text === "string" && text.length > 0 ? text : null;
}

function finish(post: Omit<SourcePost, "cashtags" | "mintAddresses">, taggedSymbols: string[], linkedUrls: string[]): SourcePost {
  const text = post.text.slice(0, MAX_TEXT_LENGTH);
  const cashtags = [...new Set([...taggedSymbols.map((s) => s.toUpperCase()), ...extractCashtags(text)])];
  // Links are shortened in the text; the expanded form is where a mint address shows.
  const mintAddresses = extractMintAddresses([text, ...linkedUrls].join("\n"));
  return { ...post, text, cashtags, mintAddresses };
}

function validDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseSyndication(json: unknown, postId: string): SourcePost | null {
  const parsed = syndicationSchema.safeParse(json);
  if (!parsed.success) return null;
  const postTime = validDate(parsed.data.created_at);
  if (!postTime) return null;
  const { user, entities } = parsed.data;
  return finish(
    {
      postId,
      handle: user.screen_name,
      displayName: user.name ?? null,
      avatarUrl: user.profile_image_url_https ?? null,
      followers: null,
      postTime,
      // This endpoint HTML-escapes &, < and >; decode so every source yields the same text.
      text: decodeEntities(longTextOf(parsed.data.note_tweet) ?? parsed.data.text),
      likes: parsed.data.favorite_count ?? 0,
      readFrom: "syndication",
    },
    (entities?.symbols ?? []).map((s) => s.text),
    (entities?.urls ?? []).flatMap((u) => (u.expanded_url ? [u.expanded_url] : [])),
  );
}

export function parseOembed(json: unknown, postId: string): SourcePost | null {
  const parsed = oembedSchema.safeParse(json);
  if (!parsed.success) return null;
  const text = textFromOembedHtml(parsed.data.html);
  const postTime = postTimeFromId(postId);
  const handle = /\/([A-Za-z0-9_]{1,15})\/?$/.exec(parsed.data.author_url)?.[1];
  if (!text || !postTime || !handle) return null;
  return finish({ postId, handle, displayName: parsed.data.author_name ?? null, avatarUrl: null, followers: null, postTime, text, likes: 0, readFrom: "oembed" }, [], []);
}

export function parseApi(json: unknown, postId: string): SourcePost | null {
  const parsed = apiSchema.safeParse(json);
  if (!parsed.success) return null;
  const { data, includes } = parsed.data;
  const postTime = validDate(data.created_at);
  const author = includes?.users?.find((u) => u.id === data.author_id) ?? includes?.users?.[0];
  if (!postTime || !author) return null;
  return finish(
    {
      postId,
      handle: author.username,
      displayName: author.name ?? null,
      avatarUrl: author.profile_image_url ?? null,
      followers: author.public_metrics?.followers_count ?? null,
      postTime,
      text: data.note_tweet?.text ?? data.text,
      likes: data.public_metrics?.like_count ?? 0,
      readFrom: "api",
    },
    (data.entities?.cashtags ?? []).map((c) => c.tag),
    (data.entities?.urls ?? []).flatMap((u) => (u.expanded_url ? [u.expanded_url] : [])),
  );
}

/* ----------------------------------------------------------------- fetching */

export interface FetchPostOptions {
  fetch?: typeof fetch;
  onReceipt?: ReceiptSink;
  /** X API bearer token; without it only the free sources are used. */
  bearerToken?: string;
  /** Host overrides for end-to-end tests. */
  bases?: { syndication?: string; oembed?: string; api?: string };
  maxAttempts?: number;
  backoffMs?: number;
  timeoutMs?: number;
}

type Attempt = { post: SourcePost | null; missing: boolean };

/** A source that is down or changed must not stop the next one from being tried. */
async function attempt(call: () => Promise<RawResponse>, parse: (json: unknown) => SourcePost | null, isMissing: (res: RawResponse) => boolean): Promise<Attempt> {
  try {
    const res = await call();
    if (isMissing(res)) return { post: null, missing: true };
    return { post: res.ok ? parse(res.json) : null, missing: false };
  } catch (error) {
    if (error instanceof ProviderError) return { post: null, missing: false };
    throw error;
  }
}

function isEmptyObject(json: unknown): boolean {
  return json !== null && typeof json === "object" && !Array.isArray(json) && Object.keys(json).length === 0;
}

export async function fetchPost(ref: PostRef, options: FetchPostOptions = {}): Promise<SourcePost> {
  const { postId } = ref;
  const shared = { provider: "x" as const, fetch: options.fetch, onReceipt: options.onReceipt, maxAttempts: options.maxAttempts ?? 2, backoffMs: options.backoffMs, timeoutMs: options.timeoutMs };
  let reportedMissing = false;

  const syndication = await attempt(
    () =>
      request({
        ...shared,
        baseUrl: options.bases?.syndication ?? SYNDICATION_BASE,
        endpoint: "/tweet-result",
        receiptEndpoint: `${SYNDICATION_BASE}/tweet-result`,
        params: { id: postId, lang: "en" },
        hiddenParams: { token: syndicationToken(postId) },
      }),
    (json) => parseSyndication(json, postId),
    (res) => res.status === 404 || (res.ok && (isEmptyObject(res.json) || (res.json as { __typename?: string } | null)?.__typename === "TweetTombstone")),
  );
  if (syndication.post) return syndication.post;
  reportedMissing ||= syndication.missing;

  const oembed = await attempt(
    () =>
      request({
        ...shared,
        baseUrl: options.bases?.oembed ?? OEMBED_BASE,
        endpoint: "/oembed",
        receiptEndpoint: `${OEMBED_BASE}/oembed`,
        params: { url: postUrl(ref.handle ?? "i", postId), omit_script: true, dnt: true },
      }),
    (json) => parseOembed(json, postId),
    (res) => res.status === 404,
  );
  if (oembed.post) return oembed.post;
  reportedMissing ||= oembed.missing;

  if (options.bearerToken) {
    const api = await attempt(
      () =>
        request({
          ...shared,
          baseUrl: options.bases?.api ?? X_API_BASE,
          endpoint: `/2/tweets/${postId}`,
          receiptEndpoint: `${X_API_BASE}/2/tweets/${postId}`,
          params: { "tweet.fields": "created_at,public_metrics,entities,note_tweet", expansions: "author_id", "user.fields": "username,name,profile_image_url,public_metrics" },
          headers: { Authorization: `Bearer ${options.bearerToken}` },
        }),
      (json) => parseApi(json, postId),
      (res) => res.status === 404 || (res.ok && (res.json as { data?: unknown } | null)?.data === undefined),
    );
    if (api.post) return api.post;
    reportedMissing ||= api.missing;
  }

  if (reportedMissing) throw new PostReadError(`post ${postId} was not found; it may be deleted, private or from a protected account`, "not_found");
  throw new PostReadError(`post ${postId} could not be read from X right now`, "unavailable");
}
