import { describe, expect, it } from "vitest";
import { createCoinGeckoClient, pickBySymbol, resolveCoins } from "../src";
import { fakeFetch } from "./helpers";

const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const UNKNOWN = "So11111111111111111111111111111111111111112";

const routes = {
  [`/onchain/networks/solana/tokens/${BONK}`]: { body: { data: { attributes: { address: BONK, name: "Bonk", symbol: "Bonk", image_url: "https://img.test/bonk.png", coingecko_coin_id: "bonk", price_usd: "0.00002" } } } },
  [`/onchain/networks/solana/tokens/${UNKNOWN}`]: { status: 404, body: {} },
  "/search": (url: URL) => {
    const q = url.searchParams.get("query");
    if (q === "BTC") return { body: { coins: [{ id: "batcat", name: "BatCat", symbol: "BTC", market_cap_rank: 900 }, { id: "bitcoin", name: "Bitcoin", symbol: "btc", market_cap_rank: 1, large: "https://img.test/btc-large.png" }, { id: "bitcoin-cash", name: "Bitcoin Cash", symbol: "bch", market_cap_rank: 20 }] } };
    if (q === "BONK") return { body: { coins: [{ id: "bonk", name: "Bonk", symbol: "bonk", market_cap_rank: 60 }] } };
    if (q === "LINK") return { body: { coins: [{ id: "chainlink", name: "Chainlink", symbol: "link", market_cap_rank: 15 }] } };
    return { body: { coins: [] } };
  },
  "/coins/bitcoin": { body: { id: "bitcoin", symbol: "btc", name: "Bitcoin", platforms: { "": "" }, image: { small: "https://img.test/btc.png" } } },
  "/coins/bonk": { body: { id: "bonk", symbol: "bonk", name: "Bonk", asset_platform_id: "solana", platforms: { solana: BONK, ethereum: "0xabc" }, image: { small: "https://img.test/bonk-cg.png" } } },
  "/coins/chainlink": { body: { id: "chainlink", symbol: "link", name: "Chainlink", asset_platform_id: "ethereum", platforms: { ethereum: "0x514", solana: UNKNOWN }, image: {} } },
};
const cg = () => createCoinGeckoClient({ apiKey: "k", fetch: fakeFetch(routes).fetch, backoffMs: 0, baseUrl: "https://cg.test" });

describe("pickBySymbol", () => {
  const coins = [
    { id: "a", name: "A", symbol: "PEPE", market_cap_rank: null },
    { id: "b", name: "B", symbol: "pepe", market_cap_rank: 40 },
    { id: "c", name: "C", symbol: "pepe", market_cap_rank: 12 },
    { id: "d", name: "D", symbol: "pepecoin", market_cap_rank: 1 },
  ];
  it("takes the best-ranked exact symbol match", () => {
    expect(pickBySymbol(coins, "Pepe")?.id).toBe("c");
  });
  it("falls back to an unranked match, and to nothing", () => {
    expect(pickBySymbol(coins.slice(0, 1), "pepe")?.id).toBe("a");
    expect(pickBySymbol(coins, "doge")).toBeNull();
  });
});

describe("resolveCoins", () => {
  it("resolves a listed coin by cashtag to its CoinGecko id", async () => {
    const coins = await resolveCoins(cg(), { cashtags: ["BTC"], mintAddresses: [] });
    expect(coins).toEqual([{ id: "bitcoin", symbol: "BTC", name: "Bitcoin", source: "coingecko", address: null, coingeckoId: "bitcoin", imageUrl: "https://img.test/btc.png", matchedBy: "cashtag" }]);
  });

  it("resolves a mint address to a Solana token, and drops addresses CoinGecko does not track", async () => {
    const coins = await resolveCoins(cg(), { cashtags: [], mintAddresses: [UNKNOWN, BONK] });
    expect(coins).toEqual([{ id: `solana:${BONK}`, symbol: "BONK", name: "Bonk", source: "onchain", address: BONK, coingeckoId: "bonk", imageUrl: "https://img.test/bonk.png", matchedBy: "mint" }]);
  });

  it("keeps a coin from another chain on its listed price, even when it has a bridged Solana address", async () => {
    const coins = await resolveCoins(cg(), { cashtags: ["LINK"], mintAddresses: [] });
    expect(coins[0]).toMatchObject({ id: "chainlink", source: "coingecko", address: null });
  });

  it("prices a listed Solana coin from its pool, and does not list it twice", async () => {
    const byTag = await resolveCoins(cg(), { cashtags: ["BONK"], mintAddresses: [] });
    expect(byTag[0]).toMatchObject({ id: `solana:${BONK}`, source: "onchain", address: BONK, matchedBy: "cashtag" });

    const both = await resolveCoins(cg(), { cashtags: ["BONK", "BTC", "NOPE"], mintAddresses: [BONK] });
    expect(both.map((c) => c.id)).toEqual([`solana:${BONK}`, "bitcoin"]);
  });
});
