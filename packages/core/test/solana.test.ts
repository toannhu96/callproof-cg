import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode, checkStampTransaction, explorerTxUrl, isSolanaSignature, MEMO_PROGRAM_ID, parseCluster, proofMemo } from "../src";

const MEMO = proofMemo("a".repeat(64));
const WALLET = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const tx = (over: Record<string, unknown> = {}, instruction: Record<string, unknown> = { programId: MEMO_PROGRAM_ID, parsed: MEMO }) => ({
  slot: 123,
  blockTime: 1_796_000_000,
  meta: { err: null },
  transaction: { message: { accountKeys: [{ pubkey: WALLET, signer: true, writable: true }, { pubkey: MEMO_PROGRAM_ID, signer: false }], instructions: [instruction] } },
  ...over,
});

describe("base58", () => {
  it("round-trips bytes, keeping leading zeros", () => {
    const bytes = Uint8Array.from([0, 0, 1, 2, 3, 255]);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
    expect(base58Encode(new Uint8Array(32))).toBe("1".repeat(32));
    expect(base58Encode(new TextEncoder().encode("hello"))).toBe("Cn8eVZg");
    expect(base58Decode("0OIl")).toBeNull();
  });
});

describe("stamp check", () => {
  it("accepts a successful transaction carrying the expected memo, and reports who signed and when", () => {
    expect(checkStampTransaction(tx(), MEMO)).toEqual({ ok: true, stamp: { signer: WALLET, slot: 123, blockTime: new Date(1_796_000_000_000) } });
  });
  it("reads a memo that arrives as raw instruction data", () => {
    const raw = { programId: "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH", data: base58Encode(new TextEncoder().encode(MEMO)) };
    expect(checkStampTransaction(tx({}, raw), MEMO).ok).toBe(true);
  });
  it("rejects a missing, failed, mismatched or foreign-program transaction", () => {
    expect(checkStampTransaction(null, MEMO)).toEqual({ ok: false, reason: "not_found" });
    expect(checkStampTransaction(tx({ meta: { err: { InstructionError: [0, "Custom"] } } }), MEMO)).toEqual({ ok: false, reason: "failed" });
    expect(checkStampTransaction(tx(), proofMemo("b".repeat(64)))).toEqual({ ok: false, reason: "wrong_memo" });
    expect(checkStampTransaction(tx({}, { programId: "11111111111111111111111111111111", parsed: MEMO }), MEMO)).toEqual({ ok: false, reason: "wrong_memo" });
    expect(checkStampTransaction({ slot: 1 }, MEMO)).toEqual({ ok: false, reason: "unreadable" });
  });
});

describe("solana helpers", () => {
  it("defaults to devnet and names mainnet either way", () => {
    expect(parseCluster(undefined)).toBe("devnet");
    expect(parseCluster("mainnet")).toBe("mainnet-beta");
    expect(parseCluster("mainnet-beta")).toBe("mainnet-beta");
  });
  it("recognises a 64-byte base58 signature and links it on the right cluster", () => {
    const signature = base58Encode(Uint8Array.from({ length: 64 }, (_, i) => i + 1));
    expect(isSolanaSignature(signature)).toBe(true);
    expect(isSolanaSignature(WALLET)).toBe(false);
    expect(explorerTxUrl(signature, "devnet")).toBe(`https://explorer.solana.com/tx/${signature}?cluster=devnet`);
    expect(explorerTxUrl(signature, "mainnet-beta")).toBe(`https://explorer.solana.com/tx/${signature}`);
  });
});
