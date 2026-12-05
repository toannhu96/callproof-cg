/** Base58 (Bitcoin alphabet), as Solana uses for addresses and signatures. No dependencies, so it is safe in the browser. */

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const INDEX = new Map([...ALPHABET].map((char, i) => [char, i]));
const BASE = 58n;

export function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const byte of bytes) n = (n << 8n) | BigInt(byte);
  let out = "";
  for (; n > 0n; n /= BASE) out = ALPHABET[Number(n % BASE)] + out;
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = ALPHABET[0] + out;
  }
  return out;
}

/** The bytes a base58 string stands for, or null when it is not base58. */
export function base58Decode(value: string): Uint8Array | null {
  let n = 0n;
  for (const char of value) {
    const digit = INDEX.get(char);
    if (digit === undefined) return null;
    n = n * BASE + BigInt(digit);
  }
  const bytes: number[] = [];
  for (; n > 0n; n >>= 8n) bytes.unshift(Number(n & 0xffn));
  for (const char of value) {
    if (char !== ALPHABET[0]) break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}
