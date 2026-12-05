import { createHash } from "node:crypto";
import type { Direction } from "./types";

/**
 * A call's fingerprint: the facts that make it a call, hashed so they fit in a
 * Solana memo. Anyone holding the same facts can recompute the hash and compare
 * it with the memo, which proves the post said this at that time even if it is
 * later deleted or edited.
 */

export const PROOF_VERSION = 1;
const MEMO_PREFIX = `callproof:v${PROOF_VERSION}:`;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export interface ProofFacts {
  postId: string;
  handle: string;
  postTime: Date;
  text: string;
  coinId: string;
  direction: Direction;
  entryPrice: number | null;
  entryPriceAt: Date | null;
}

export interface ProofPayload {
  v: number;
  postId: string;
  handle: string;
  postTime: string;
  textSha256: string;
  coinId: string;
  direction: Direction;
  entryPrice: number | null;
  entryPriceAt: string | null;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** The exact object that is hashed. Key order is fixed here, so the JSON is canonical. */
export function proofPayload(facts: ProofFacts): ProofPayload {
  return {
    v: PROOF_VERSION,
    postId: facts.postId,
    handle: facts.handle.toLowerCase(),
    postTime: facts.postTime.toISOString(),
    textSha256: sha256Hex(facts.text),
    coinId: facts.coinId,
    direction: facts.direction,
    entryPrice: facts.entryPrice,
    entryPriceAt: facts.entryPriceAt?.toISOString() ?? null,
  };
}

export function proofHash(facts: ProofFacts): string {
  return sha256Hex(JSON.stringify(proofPayload(facts)));
}

export function proofMemo(hash: string): string {
  if (!SHA256_HEX.test(hash)) throw new RangeError("a proof hash is 64 lower-case hex characters");
  return `${MEMO_PREFIX}${hash}`;
}

/** The hash inside a memo written by `proofMemo`, or null for any other memo. */
export function hashFromMemo(memo: string): string | null {
  if (!memo.startsWith(MEMO_PREFIX)) return null;
  const hash = memo.slice(MEMO_PREFIX.length);
  return SHA256_HEX.test(hash) ? hash : null;
}
