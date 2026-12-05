import { base58Decode } from "./base58";

/**
 * Reading a stamp back from Solana.
 *
 * A stamp is a transaction with one Memo instruction holding a call's
 * fingerprint. These helpers work on the JSON a Solana RPC node returns for
 * `getTransaction` with `jsonParsed` encoding, so they need no Solana library.
 */

export type SolanaCluster = "mainnet-beta" | "devnet";

/** SPL Memo v3: immutable, and the version explorers and indexers display. */
export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
/** Memo programs whose instructions are accepted when reading a stamp back. */
const MEMO_PROGRAM_IDS = new Set([MEMO_PROGRAM_ID, "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo", "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH"]);

const SIGNATURE_BYTES = 64;

/** CAIP-2 chain ids, as Solana Actions and Wallet Standard name the clusters. */
export const SOLANA_CHAIN_IDS: Record<SolanaCluster, string> = {
  "mainnet-beta": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  devnet: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

/** The names Wallet Standard wallets use for the clusters in `chains` and `signAndSendTransaction`. */
export const WALLET_CHAINS: Record<SolanaCluster, string> = {
  "mainnet-beta": "solana:mainnet",
  devnet: "solana:devnet",
};

export const DEFAULT_RPC_URLS: Record<SolanaCluster, string> = {
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
};

export function parseCluster(value: string | undefined): SolanaCluster {
  return value === "mainnet-beta" || value === "mainnet" ? "mainnet-beta" : "devnet";
}

export function isSolanaSignature(value: string): boolean {
  return value.length >= 64 && value.length <= 90 && base58Decode(value)?.length === SIGNATURE_BYTES;
}

export function explorerTxUrl(signature: string, cluster: SolanaCluster): string {
  return `https://explorer.solana.com/tx/${signature}${cluster === "devnet" ? "?cluster=devnet" : ""}`;
}

export interface StampOnChain {
  /** The fee payer: the wallet that chose to stamp the call. */
  signer: string;
  slot: number | null;
  blockTime: Date | null;
}

export type StampCheck = { ok: true; stamp: StampOnChain } | { ok: false; reason: "not_found" | "failed" | "wrong_memo" | "unreadable" };

interface ParsedInstruction {
  programId?: unknown;
  parsed?: unknown;
  data?: unknown;
}

function memoText(instruction: ParsedInstruction): string | null {
  if (typeof instruction.programId !== "string" || !MEMO_PROGRAM_IDS.has(instruction.programId)) return null;
  if (typeof instruction.parsed === "string") return instruction.parsed;
  // A memo program the node does not parse arrives as base58 instruction data.
  if (typeof instruction.data !== "string") return null;
  const bytes = base58Decode(instruction.data);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

/**
 * Check a `getTransaction` result (jsonParsed) against the memo a stamp must
 * carry. The transaction must have succeeded and contain exactly that memo.
 */
export function checkStampTransaction(result: unknown, expectedMemo: string): StampCheck {
  if (result === null || result === undefined) return { ok: false, reason: "not_found" };
  const tx = result as {
    slot?: unknown;
    blockTime?: unknown;
    meta?: { err?: unknown } | null;
    transaction?: { message?: { accountKeys?: unknown; instructions?: unknown } };
  };
  const message = tx.transaction?.message;
  if (!tx.meta || !message || !Array.isArray(message.instructions) || !Array.isArray(message.accountKeys)) return { ok: false, reason: "unreadable" };
  if (tx.meta.err !== null && tx.meta.err !== undefined) return { ok: false, reason: "failed" };

  const memos = (message.instructions as ParsedInstruction[]).map(memoText).filter((m): m is string => m !== null);
  if (!memos.includes(expectedMemo)) return { ok: false, reason: "wrong_memo" };

  const first = message.accountKeys[0] as { pubkey?: unknown; signer?: unknown } | string | undefined;
  const signer = typeof first === "string" ? first : typeof first?.pubkey === "string" && first.signer !== false ? first.pubkey : null;
  if (!signer) return { ok: false, reason: "unreadable" };

  return {
    ok: true,
    stamp: {
      signer,
      slot: typeof tx.slot === "number" ? tx.slot : null,
      blockTime: typeof tx.blockTime === "number" ? new Date(tx.blockTime * 1000) : null,
    },
  };
}
