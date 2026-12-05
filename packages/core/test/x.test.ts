import { describe, expect, it } from "vitest";
import {
  base58ByteLength,
  extractCashtags,
  extractMintAddresses,
  fetchPost,
  isSolanaAddress,
  parseApi,
  parseOembed,
  parsePostRef,
  parseSyndication,
  PostReadError,
  postTimeFromId,
  syndicationToken,
  textFromOembedHtml,
} from "../src";
import { fakeFetch, receiptLog } from "./helpers";

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const POST_ID = "1346889436626259968";
const POST_TIME = "2021-01-06T18:40:40.344Z";

const syndicationBody = {
  __typename: "Tweet",
  text: "$wif looks ready. Loading more here https://t.co/abc",
  created_at: "2021-01-06T18:40:40.000Z",
  favorite_count: 12,
  user: { screen_name: "SomeCaller", name: "Some Caller", profile_image_url_https: "https://pbs.twimg.com/profile_images/1/a_normal.jpg" },
  entities: { symbols: [{ text: "wif" }], urls: [{ expanded_url: `https://dexscreener.com/solana/${BONK}` }] },
};
const oembedBody = {
  author_name: "Some Caller",
  author_url: "https://x.com/SomeCaller",
  html: '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">$BTC to 70k &amp; beyond<br>by Friday &#39;26 <a href="https://t.co/x">pic</a></p>&mdash; Some Caller (@SomeCaller) <a href="https://x.com/SomeCaller/status/1">January 6, 2021</a></blockquote>',
};

describe("parsePostRef", () => {
  it("reads the id and handle from x.com and twitter.com links", () => {
    expect(parsePostRef(`https://x.com/SomeCaller/status/${POST_ID}?s=20`)).toEqual({ postId: POST_ID, handle: "SomeCaller" });
    expect(parsePostRef(`https://mobile.twitter.com/SomeCaller/status/${POST_ID}/photo/1`)).toEqual({ postId: POST_ID, handle: "SomeCaller" });
    expect(parsePostRef(`  https://x.com/i/web/status/${POST_ID} `)).toEqual({ postId: POST_ID, handle: null });
    expect(parsePostRef(`https://x.com/i/status/${POST_ID}`)).toEqual({ postId: POST_ID, handle: null });
    expect(parsePostRef(`https://x.com/a/status/0${POST_ID}`)?.postId).toBe(POST_ID);
  });
  it("refuses other hosts, lookalike hosts, profiles and non-links", () => {
    expect(parsePostRef(`https://x.com.evil.test/a/status/${POST_ID}`)).toBeNull();
    expect(parsePostRef(`https://evil.test/x.com/a/status/${POST_ID}`)).toBeNull();
    expect(parsePostRef("https://x.com/SomeCaller")).toBeNull();
    expect(parsePostRef("https://x.com/SomeCaller/status/abc")).toBeNull();
    expect(parsePostRef(`javascript://x.com/a/status/${POST_ID}`)).toBeNull();
    expect(parsePostRef("not a link")).toBeNull();
  });
});

describe("post ids", () => {
  it("derives the creation time from a snowflake id", () => {
    expect(postTimeFromId(POST_ID)?.toISOString()).toBe(POST_TIME);
  });
  it("has no time for ids from before snowflakes, or for junk", () => {
    expect(postTimeFromId("20")).toBeNull();
    expect(postTimeFromId("12ab")).toBeNull();
  });
  it("derives a token of letters and digits only", () => {
    expect(syndicationToken(POST_ID)).toMatch(/^[a-z1-9]+$/);
  });
});

describe("extraction", () => {
  it("accepts 32-byte base58 strings only", () => {
    expect(base58ByteLength(BONK)).toBe(32);
    expect(isSolanaAddress(BONK)).toBe(true);
    expect(isSolanaAddress("11111111111111111111111111111111")).toBe(true);
    expect(isSolanaAddress("0OIl".repeat(10))).toBe(false);
    expect(isSolanaAddress("abcdefghijkmnopqrstuvwxyzabcdefghijkmnop")).toBe(false);
  });
  it("finds mint addresses in text and links, once each", () => {
    expect(extractMintAddresses(`ca: ${BONK}\nhttps://pump.fun/coin/${BONK} and words`)).toEqual([BONK]);
  });
  it("finds cashtags, upper-cased, and ignores prices and mid-word dollars", () => {
    expect(extractCashtags("$btc and $WIF, not $100 or US$5 or a$b. $1000SATS too; $btc again")).toEqual(["BTC", "WIF", "1000SATS"]);
    expect(extractCashtags("from $5k to $100K, then $2M and $1B, on $SOL")).toEqual(["SOL"]);
  });
});

describe("parsers", () => {
  it("reads a widget response: exact time, author, tagged symbols, mints from expanded links", () => {
    expect(parseSyndication(syndicationBody, POST_ID)).toEqual({
      postId: POST_ID,
      handle: "SomeCaller",
      displayName: "Some Caller",
      avatarUrl: "https://pbs.twimg.com/profile_images/1/a_normal.jpg",
      followers: null,
      postTime: new Date("2021-01-06T18:40:40.000Z"),
      text: syndicationBody.text,
      cashtags: ["WIF"],
      mintAddresses: [BONK],
      likes: 12,
      readFrom: "syndication",
    });
  });
  it("prefers the long-post text when present, and rejects unusable bodies", () => {
    const long = { ...syndicationBody, note_tweet: { note_tweet_results: { result: { text: "the full long text $SOL" } } } };
    expect(parseSyndication(long, POST_ID)?.text).toBe("the full long text $SOL");
    expect(parseSyndication({ ...syndicationBody, text: "$BTC &gt; 70k &amp; rising" }, POST_ID)?.text).toBe("$BTC > 70k & rising");
    expect(parseSyndication({}, POST_ID)).toBeNull();
    expect(parseSyndication({ ...syndicationBody, created_at: "never" }, POST_ID)).toBeNull();
  });
  it("reads an oEmbed response: decoded text, handle from the author link, time from the id", () => {
    expect(textFromOembedHtml(oembedBody.html)).toBe("$BTC to 70k & beyond\nby Friday '26 pic");
    const post = parseOembed(oembedBody, POST_ID)!;
    expect(post).toMatchObject({ handle: "SomeCaller", cashtags: ["BTC"], followers: null, readFrom: "oembed" });
    expect(post.postTime.toISOString()).toBe(POST_TIME);
    expect(parseOembed(oembedBody, "20")).toBeNull();
  });
  it("reads an X API response with follower count", () => {
    const body = {
      data: { id: POST_ID, text: "short", created_at: POST_TIME, author_id: "7", public_metrics: { like_count: 3 }, note_tweet: { text: "long $jup call" }, entities: { cashtags: [{ tag: "jup" }] } },
      includes: { users: [{ id: "7", username: "SomeCaller", name: "Some Caller", public_metrics: { followers_count: 4200 } }] },
    };
    expect(parseApi(body, POST_ID)).toMatchObject({ handle: "SomeCaller", followers: 4200, text: "long $jup call", cashtags: ["JUP"], likes: 3, readFrom: "api" });
  });
});

describe("fetchPost", () => {
  const ref = { postId: POST_ID, handle: "SomeCaller" };
  const bases = { syndication: "https://syn.test", oembed: "https://oembed.test", api: "https://api.test" };

  it("uses the widget endpoint first and keeps its token out of the receipt", async () => {
    const fake = fakeFetch({ "/tweet-result": { body: syndicationBody } });
    const log = receiptLog();

    const post = await fetchPost(ref, { fetch: fake.fetch, onReceipt: log.onReceipt, bases, backoffMs: 0 });

    expect(post.readFrom).toBe("syndication");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.url.searchParams.get("token")).toBeTruthy();
    expect(log.receipts[0]).toMatchObject({ provider: "x", endpoint: "https://cdn.syndication.twimg.com/tweet-result", params: { id: POST_ID, lang: "en" } });
  });

  it("falls back to oEmbed when the widget endpoint fails", async () => {
    const fake = fakeFetch({ "/tweet-result": { status: 500, body: "oops" }, "/oembed": { body: oembedBody } });

    const post = await fetchPost(ref, { fetch: fake.fetch, bases, backoffMs: 0 });

    expect(post.readFrom).toBe("oembed");
    expect(fake.calls.at(-1)!.url.searchParams.get("url")).toBe(`https://x.com/SomeCaller/status/${POST_ID}`);
  });

  it("uses the X API last, and only when a token is configured", async () => {
    const apiBody = { data: { id: POST_ID, text: "$sol up", created_at: POST_TIME, author_id: "7" }, includes: { users: [{ id: "7", username: "SomeCaller" }] } };
    const routes = { "/tweet-result": { status: 500, body: "x" }, "/oembed": { status: 500, body: "x" }, "/2/tweets": { body: apiBody } };

    const withToken = fakeFetch(routes);
    const post = await fetchPost(ref, { fetch: withToken.fetch, bases, backoffMs: 0, bearerToken: "tok" });
    expect(post.readFrom).toBe("api");
    expect(new Headers(withToken.calls.at(-1)!.init?.headers).get("authorization")).toBe("Bearer tok");

    const without = fakeFetch(routes);
    await expect(fetchPost(ref, { fetch: without.fetch, bases, backoffMs: 0 })).rejects.toMatchObject({ kind: "unavailable" });
    expect(without.calls.some((c) => c.url.pathname.startsWith("/2/tweets"))).toBe(false);
  });

  it("reports a deleted post as not_found", async () => {
    const fake = fakeFetch({ "/tweet-result": { body: {} }, "/oembed": { status: 404, body: "" } });
    const error = await fetchPost(ref, { fetch: fake.fetch, bases, backoffMs: 0 }).catch((e) => e);
    expect(error).toBeInstanceOf(PostReadError);
    expect(error.kind).toBe("not_found");
  });
});
