import "server-only";
import { currentPrices, type CurrentPrice } from "@tr/db";
import { pricesFactory } from "./providers";
import { db } from "./server";

/**
 * "Price now" for the coins on a page. Cached in the database for five minutes
 * per coin, so page views do not spend API calls. A failure shows no price
 * rather than breaking the page.
 */
export async function pricesNow(coinIds: string[]): Promise<Map<string, CurrentPrice>> {
  try {
    return await currentPrices(await db(), pricesFactory(), coinIds);
  } catch (error) {
    console.error("price now failed", error);
    return new Map();
  }
}
