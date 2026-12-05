/**
 * Stand-in for the outside services the app talks to, for end-to-end tests:
 *
 *   /cg/...     CoinGecko Pro API (search, coins, market chart, simple price, onchain tokens and candles)
 *   /x/...      X's embed data endpoint and oEmbed
 *   /llm/...    Anthropic Messages API
 *   /rpc        a Solana JSON-RPC node
 *
 * The test controls coins, prices, posts and chain state through POST /__control.
 */
import { createServer } from "node:http";

const port = Number(process.env.FAKE_API_PORT ?? 4319);
const HOUR = 3_600_000;
const MINUTE = 60_000;

let state = {
  keyMissing: false,
  t0: Date.parse("2026-11-20T12:00:00.000Z"),
  /** Listed coins by CoinGecko id: price = base * e^(perHour * hours since t0). */
  coins: {
    bitcoin: { symbol: "btc", name: "Bitcoin", rank: 1, base: 60000, perHour: 0 },
    ethereum: { symbol: "eth", name: "Ethereum", rank: 2, base: 2000, perHour: 0 },
  },
  /** Solana tokens by mint address. */
  tokens: {},
  /** X posts by id: { handle, name, postTime (ms), text, symbols?, widgetDown? }. */
  posts: {},
  /** Solana transactions by signature, as getTransaction (jsonParsed) returns them. */
  transactions: {},
};

const priceOf = (model, t) => model.base * Math.exp((model.perHour * (t - state.t0)) / HOUR);
const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};

function coinGecko(path, query, res) {
  if (state.keyMissing) return send(res, 401, { status: { error_code: 10002, error_message: "API Key Missing" } });
  let m;
  if (path === "/key") return send(res, 200, { plan: "Analyst" });
  if (path === "/search") {
    const q = (query.get("query") ?? "").toLowerCase();
    const coins = Object.entries(state.coins)
      .filter(([id, c]) => c.symbol === q || id === q)
      .map(([id, c]) => ({ id, name: c.name, symbol: c.symbol, market_cap_rank: c.rank, thumb: null, large: null }));
    return send(res, 200, { coins });
  }
  if (path === "/simple/price") {
    const out = {};
    for (const id of (query.get("ids") ?? "").split(",")) if (state.coins[id]) out[id] = { usd: priceOf(state.coins[id], Date.now()) };
    return send(res, 200, out);
  }
  if ((m = /^\/coins\/([^/]+)\/market_chart\/range$/.exec(path))) {
    const coin = state.coins[m[1]];
    if (!coin) return send(res, 404, { error: "coin not found" });
    const from = Number(query.get("from")) * 1000;
    const to = Number(query.get("to")) * 1000;
    const prices = [];
    // Hourly points, a few seconds off the hour as the live API returns them.
    for (let t = Math.ceil(from / HOUR) * HOUR; t <= to; t += HOUR) prices.push([t + 4000, priceOf(coin, t)]);
    return send(res, 200, { prices, market_caps: [], total_volumes: [] });
  }
  if ((m = /^\/coins\/([^/]+)$/.exec(path))) {
    const coin = state.coins[m[1]];
    if (!coin) return send(res, 404, { error: "coin not found" });
    return send(res, 200, { id: m[1], symbol: coin.symbol, name: coin.name, platforms: coin.mint ? { solana: coin.mint } : { "": "" }, image: {}, market_cap_rank: coin.rank });
  }
  if ((m = /^\/onchain\/simple\/networks\/solana\/token_price\/(.+)$/.exec(path))) {
    const token_prices = {};
    for (const mint of m[1].split(",")) if (state.tokens[mint]) token_prices[mint] = String(priceOf(state.tokens[mint], Date.now()));
    return send(res, 200, { data: { id: "x", type: "simple_token_price", attributes: { token_prices } } });
  }
  if ((m = /^\/onchain\/networks\/solana\/tokens\/([^/]+)\/ohlcv\/minute$/.exec(path))) {
    const token = state.tokens[m[1]];
    if (!token) return send(res, 404, { errors: [{ status: "404", title: "Not Found" }] });
    const before = Number(query.get("before_timestamp")) * 1000;
    const limit = Number(query.get("limit") ?? 100);
    const list = [];
    // Newest first, like the live API. A token "dies" at diedAt: no candles after it.
    for (let t = Math.floor(before / MINUTE) * MINUTE, n = 0; n < limit; t -= MINUTE, n++) {
      if (token.diedAt && t > token.diedAt) continue;
      const p = priceOf(token, t);
      list.push([t / 1000, p, p, p, p, 1000]);
    }
    return send(res, 200, { data: { id: "x", type: "ohlcv_request_response", attributes: { ohlcv_list: list } } });
  }
  if ((m = /^\/onchain\/networks\/solana\/tokens\/([^/]+)(\/info)?$/.exec(path))) {
    const token = state.tokens[m[1]];
    if (!token) return send(res, 404, { errors: [{ status: "404", title: "Not Found" }] });
    return send(res, 200, { data: { id: `solana_${m[1]}`, type: "token", attributes: { address: m[1], name: token.name, symbol: token.symbol, image_url: null, coingecko_coin_id: null, price_usd: String(priceOf(token, Date.now())), total_reserve_in_usd: "125000.5" } } });
  }
  return send(res, 404, { error: "unknown path" });
}

function xApi(path, query, res) {
  if (path === "/tweet-result") {
    const post = state.posts[query.get("id")];
    if (!post) return send(res, 200, {});
    if (post.widgetDown) return send(res, 500, "down");
    return send(res, 200, {
      __typename: "Tweet",
      text: post.text,
      created_at: new Date(post.postTime).toISOString(),
      favorite_count: 5,
      user: { screen_name: post.handle, name: post.name ?? post.handle, profile_image_url_https: "https://example.invalid/not-allowed.jpg" },
      entities: { symbols: (post.symbols ?? []).map((text) => ({ text })), urls: [] },
    });
  }
  if (path === "/oembed") {
    const id = /status\/(\d+)/.exec(query.get("url") ?? "")?.[1];
    const post = id ? state.posts[id] : null;
    if (!post) return send(res, 404, "");
    const escaped = post.text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return send(res, 200, { author_name: post.name ?? post.handle, author_url: `https://x.com/${post.handle}`, html: `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">${escaped}</p>&mdash; ${post.handle}</blockquote>` });
  }
  return send(res, 404, "");
}

/** The post text carries markers so the test decides what the "model" says. */
function assess(body) {
  const { post_text: text = "", candidate_coins: candidates = [] } = JSON.parse(body.messages?.[0]?.content ?? "{}");
  const direction = text.includes("[bull]") ? "bullish" : text.includes("[bear]") ? "bearish" : "neutral";
  const news = text.includes("[news]");
  const pick = /\[coin(\d)\]/.exec(text);
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model: body.model,
    stop_reason: "tool_use",
    content: [
      {
        type: "tool_use",
        id: "toolu_fake",
        name: "record_assessment",
        input: {
          is_call_probability: direction === "neutral" || news ? 0.15 : 0.92,
          main_coin_index: pick ? Math.min(Number(pick[1]), Math.max(0, candidates.length - 1)) : 0,
          direction,
          direction_confidence: 0.9,
          specificity: 2,
          is_news_repost_probability: news ? 0.9 : 0.05,
        },
      },
    ],
    usage: { input_tokens: 150, output_tokens: 40 },
  };
}

function solanaRpc(body, res) {
  const reply = (result) => send(res, 200, { jsonrpc: "2.0", id: body.id, result });
  if (body.method === "getLatestBlockhash") return reply({ context: { slot: 1 }, value: { blockhash: "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi", lastValidBlockHeight: 1000 } });
  if (body.method === "getTransaction") return reply(state.transactions[body.params?.[0]] ?? null);
  return send(res, 200, { jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Method not found" } });
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => resolve(raw));
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  const path = url.pathname;
  try {
    if (path === "/__control" && req.method === "POST") {
      state = { ...state, ...JSON.parse(await readBody(req)) };
      return send(res, 200, { ok: true });
    }
    if (path === "/__health") return send(res, 200, { ok: true });
    if (path.startsWith("/cg/")) return coinGecko(path.slice(3), url.searchParams, res);
    if (path.startsWith("/x/")) return xApi(path.slice(2), url.searchParams, res);
    if (path === "/llm/v1/messages" && req.method === "POST") return send(res, 200, assess(JSON.parse(await readBody(req))));
    if (path === "/rpc" && req.method === "POST") return solanaRpc(JSON.parse(await readBody(req)), res);
    return send(res, 404, { error: "no such stand-in" });
  } catch (error) {
    return send(res, 500, { error: String(error) });
  }
}).listen(port, () => console.log(`fake APIs on :${port}`));
