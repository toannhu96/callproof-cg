import { z } from "zod";

/** Onchain endpoints return numbers as strings; accept both and reject junk. */
const numeric = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: "custom", message: `not a number: ${String(v)}` });
    return z.NEVER;
  }
  return n;
});
const nullableNumeric = numeric.nullable().optional();

export const searchSchema = z
  .object({
    coins: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          symbol: z.string(),
          market_cap_rank: z.number().nullable().optional(),
          thumb: z.string().nullable().optional(),
          large: z.string().nullable().optional(),
        })
        .loose(),
    ),
  })
  .loose();
export type SearchCoin = z.infer<typeof searchSchema>["coins"][number];

export const coinSchema = z
  .object({
    id: z.string(),
    symbol: z.string(),
    name: z.string(),
    /** The chain the coin is native to, e.g. "solana"; null for coins with their own chain. */
    asset_platform_id: z.string().nullable().optional(),
    /** Asset platform id -> contract address; native coins carry an empty entry. */
    platforms: z.record(z.string(), z.string().nullable()).optional(),
    image: z.object({ thumb: z.string().optional(), small: z.string().optional(), large: z.string().optional() }).loose().optional(),
    market_cap_rank: z.number().nullable().optional(),
  })
  .loose();
export type CoinDetail = z.infer<typeof coinSchema>;

export const marketChartRangeSchema = z
  .object({
    prices: z.array(z.tuple([z.number(), z.number().nullable()])),
  })
  .loose();

export const simplePriceSchema = z.record(z.string(), z.object({ usd: z.number().nullable().optional() }).loose());

export const onchainTokenSchema = z
  .object({
    data: z
      .object({
        attributes: z
          .object({
            address: z.string(),
            name: z.string().nullable().optional(),
            symbol: z.string().nullable().optional(),
            image_url: z.string().nullable().optional(),
            coingecko_coin_id: z.string().nullable().optional(),
            price_usd: nullableNumeric,
            total_reserve_in_usd: nullableNumeric,
          })
          .loose(),
      })
      .loose(),
  })
  .loose();
export type OnchainToken = z.infer<typeof onchainTokenSchema>["data"]["attributes"];

/** Safety fields arrive in an unsettled shape, so they are kept as-is for display only. */
export const onchainTokenInfoSchema = z
  .object({
    data: z
      .object({
        attributes: z
          .object({
            address: z.string(),
            image_url: z.string().nullable().optional(),
            mint_authority: z.unknown().optional(),
            freeze_authority: z.unknown().optional(),
            is_honeypot: z.unknown().optional(),
            gt_score: z.number().nullable().optional(),
          })
          .loose(),
      })
      .loose(),
  })
  .loose();
export type OnchainTokenInfo = z.infer<typeof onchainTokenInfoSchema>["data"]["attributes"];

/** [unix seconds, open, high, low, close, volume] */
export const onchainOhlcvSchema = z
  .object({
    data: z
      .object({
        attributes: z.object({ ohlcv_list: z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])) }).loose(),
      })
      .loose(),
  })
  .loose();

export const onchainSimplePriceSchema = z
  .object({
    data: z
      .object({
        attributes: z.object({ token_prices: z.record(z.string(), nullableNumeric) }).loose(),
      })
      .loose(),
  })
  .loose();

export const keySchema = z.object({ plan: z.string().optional() }).loose();
