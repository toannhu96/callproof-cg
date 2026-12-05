import { explorerTxUrl, isSolanaSignature, proofMemo } from "@tr/core";
import { getCallProof, listProofs, saveProof } from "@tr/db";
import { db, json, rateLimited } from "@/lib/server";
import { SolanaRpcError, solanaCluster, verifyStamp } from "@/lib/solana";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY_BYTES = 1024;
const PROOFS_PER_MINUTE = 10;

const MESSAGES: Record<string, string> = {
  invalid: "Send a JSON body with the transaction `signature`.",
  no_call: "No call with that id.",
  not_found: "Solana has no confirmed transaction with that signature yet. Try again in a few seconds.",
  failed: "That transaction failed on chain, so it proves nothing.",
  wrong_memo: "That transaction does not carry this call's fingerprint.",
  unreadable: "That transaction could not be read.",
  rpc: "Solana is not answering right now. Try again in a minute.",
  rate_limited: "Too many requests. Wait a minute and try again.",
};

const fail = (request: Request, error: string, status: number) => json({ ok: false, error, message: MESSAGES[error] }, request, { status, cache: "no-store" });

function parseCallId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const callId = parseCallId((await params).id);
  if (callId === null) return fail(request, "no_call", 404);
  const database = await db();
  const proof = await getCallProof(database, callId);
  if (!proof) return fail(request, "no_call", 404);
  const stamps = await listProofs(database, callId);
  return json({ ok: true, hash: proof.hash, payload: proof.payload, memo: proofMemo(proof.hash), stamps: stamps.map((s) => ({ ...s, explorerUrl: explorerTxUrl(s.signature, s.cluster) })) }, request);
}

/**
 * Record a stamp. The client only names a transaction; the server reads it back
 * from Solana and stores it only if it succeeded and carries this call's
 * fingerprint. Who signed and when come from the chain, not from the request.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (rateLimited(request, PROOFS_PER_MINUTE)) return fail(request, "rate_limited", 429);
  const callId = parseCallId((await params).id);
  if (callId === null) return fail(request, "no_call", 404);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return fail(request, "invalid", 413);
  let signature: unknown;
  try {
    signature = (JSON.parse(raw) as { signature?: unknown }).signature;
  } catch {
    return fail(request, "invalid", 400);
  }
  if (typeof signature !== "string" || !isSolanaSignature(signature)) return fail(request, "invalid", 400);

  const database = await db();
  const proof = await getCallProof(database, callId);
  if (!proof) return fail(request, "no_call", 404);

  const stored = (await listProofs(database, callId)).find((p) => p.signature === signature);
  if (stored) return json({ ok: true, created: false, signature, signer: stored.signer, explorerUrl: explorerTxUrl(signature, stored.cluster) }, request, { cache: "no-store" });

  try {
    const check = await verifyStamp(signature, proofMemo(proof.hash));
    if (!check.ok) return fail(request, check.reason, check.reason === "not_found" ? 404 : 422);
    const cluster = solanaCluster();
    const created = await saveProof(database, { callId, hash: proof.hash, signature, signer: check.stamp.signer, cluster, slot: check.stamp.slot, blockTime: check.stamp.blockTime });
    return json({ ok: true, created, signature, signer: check.stamp.signer, explorerUrl: explorerTxUrl(signature, cluster) }, request, { cache: "no-store", status: created ? 201 : 200 });
  } catch (e) {
    if (e instanceof SolanaRpcError) {
      console.error("stamp could not be verified", callId, e);
      return fail(request, "rpc", 502);
    }
    throw e;
  }
}
