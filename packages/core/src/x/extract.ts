import { base58Decode } from "../base58";

const SOLANA_ADDRESS_BYTES = 32;
const MINT_CANDIDATE = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;
/** $BTC, $WIF, $1000SATS: a dollar sign, then 2-10 letters or digits with at least one letter. */
const CASHTAG = /(?<![A-Za-z0-9_$])\$([A-Za-z0-9]{2,10})(?![A-Za-z0-9])/g;

/** Byte length of a base58 string, or null when it is not base58. */
export function base58ByteLength(value: string): number | null {
  return base58Decode(value)?.length ?? null;
}

export function isSolanaAddress(value: string): boolean {
  return value.length >= 32 && value.length <= 44 && base58ByteLength(value) === SOLANA_ADDRESS_BYTES;
}

/** Strings in the text that are well-formed Solana addresses, in order of first appearance. */
export function extractMintAddresses(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(MINT_CANDIDATE)) {
    if (isSolanaAddress(match[0])) found.add(match[0]);
  }
  return [...found];
}

/** A dollar amount written short: $5k, $100K, $2M, $1.5B is caught earlier by the dot. */
const SHORT_AMOUNT = /^\d+[kmbt]$/i;

/** Upper-cased cashtags in order of first appearance. Amounts ($100, $5k, $2M) are not cashtags. */
export function extractCashtags(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(CASHTAG)) {
    const symbol = match[1]!;
    if (/[A-Za-z]/.test(symbol) && !SHORT_AMOUNT.test(symbol)) found.add(symbol.toUpperCase());
  }
  return [...found];
}
