import "server-only";
import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import { checkStampTransaction, DEFAULT_RPC_URLS, MEMO_PROGRAM_ID, parseCluster, SOLANA_CHAIN_IDS, type SolanaCluster, type StampCheck } from "@tr/core";

const RPC_TIMEOUT_MS = 10_000;
/** A transaction just sent may take a few seconds to be readable; wait at most about 12 seconds in all. */
const CONFIRM_ATTEMPTS = 4;
const CONFIRM_DELAY_MS = 2_000;
const CONFIRM_RPC_TIMEOUT_MS = 4_000;
const ACTION_VERSION = "2.4";

export function solanaCluster(): SolanaCluster {
  return parseCluster(process.env.SOLANA_CLUSTER);
}

function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL || DEFAULT_RPC_URLS[solanaCluster()];
}

export class SolanaRpcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SolanaRpcError";
  }
}

async function rpc<T>(method: string, params: unknown[], timeoutMs: number = RPC_TIMEOUT_MS): Promise<T> {
  let res: Response;
  try {
    res = await fetch(rpcUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (cause) {
    throw new SolanaRpcError(`Solana RPC ${method} could not be reached: ${String(cause)}`);
  }
  if (!res.ok) throw new SolanaRpcError(`Solana RPC ${method} returned HTTP ${res.status}`);
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (body.error) throw new SolanaRpcError(`Solana RPC ${method} failed: ${body.error.message ?? "unknown error"}`);
  return body.result as T;
}

/**
 * An unsigned transaction with one Memo instruction, paid for and signed by
 * `account`. Returned base64-encoded, as Solana Actions expect.
 */
export async function buildMemoTransaction(account: string, memo: string): Promise<string> {
  const latest = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const payer = address(account);
  const message = pipe(
    createTransactionMessage({ version: "legacy" }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash(latest.value.blockhash), lastValidBlockHeight: BigInt(latest.value.lastValidBlockHeight) }, m),
    (m) =>
      appendTransactionMessageInstruction(
        { programAddress: address(MEMO_PROGRAM_ID), accounts: [{ address: payer, role: AccountRole.READONLY_SIGNER }], data: new TextEncoder().encode(memo) },
        m,
      ),
  );
  return getBase64EncodedWireTransaction(compileTransaction(message));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read a transaction back from the chain and check it carries the expected memo. Waits briefly for a fresh one to land. */
export async function verifyStamp(signature: string, expectedMemo: string): Promise<StampCheck> {
  let check: StampCheck = { ok: false, reason: "not_found" };
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt++) {
    const result = await rpc<unknown>("getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }], CONFIRM_RPC_TIMEOUT_MS);
    check = checkStampTransaction(result, expectedMemo);
    if (check.ok || check.reason !== "not_found") return check;
    if (attempt < CONFIRM_ATTEMPTS - 1) await sleep(CONFIRM_DELAY_MS);
  }
  return check;
}

/** Headers every Solana Action response must carry, so wallets on any origin can call it. */
export function actionHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
    "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
    "X-Action-Version": ACTION_VERSION,
    "X-Blockchain-Ids": SOLANA_CHAIN_IDS[solanaCluster()],
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
}

export function siteUrl(request: Request): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/$/, "");
}
