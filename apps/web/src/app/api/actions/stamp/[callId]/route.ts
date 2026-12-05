import { isSolanaAddress, proofMemo } from "@tr/core";
import { getCall, getCallProof } from "@tr/db";
import { db, rateLimited } from "@/lib/server";
import { actionHeaders, buildMemoTransaction, siteUrl, SolanaRpcError, solanaCluster } from "@/lib/solana";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024;
const STAMPS_PER_MINUTE = 20;

type Params = { params: Promise<{ callId: string }> };

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: actionHeaders() });
/** Solana Actions report failures as `{ message }`. */
const actionError = (message: string, status: number) => reply({ message }, status);

function parseCallId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function OPTIONS() {
  return new Response(null, { status: 200, headers: actionHeaders() });
}

/** Solana Action metadata: what a wallet or Blink shows before the user signs. */
export async function GET(request: Request, { params }: Params) {
  const callId = parseCallId((await params).callId);
  const call = callId === null ? null : await getCall(await db(), callId);
  if (!call) return actionError("No call with that id.", 404);

  const who = `@${call.handle ?? call.nickname}`;
  return reply({
    type: "action",
    icon: `${siteUrl(request)}/logo-mark.svg`,
    title: `Stamp ${who}'s ${call.direction} call on ${call.symbol}`,
    description: `Write this call's fingerprint to Solana (${solanaCluster()}) as a memo. It proves what the post said and when, even if the post is later deleted. You pay only the network fee.`,
    label: "Stamp on Solana",
  });
}

/** Build the memo transaction for the wallet in the request body to sign. */
export async function POST(request: Request, { params }: Params) {
  if (rateLimited(request, STAMPS_PER_MINUTE)) return actionError("Too many requests. Wait a minute and try again.", 429);
  const callId = parseCallId((await params).callId);
  if (callId === null) return actionError("No call with that id.", 404);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return actionError("Request body is too large.", 413);
  let account: unknown;
  try {
    account = (JSON.parse(raw) as { account?: unknown }).account;
  } catch {
    return actionError("Send a JSON body with an `account` field.", 400);
  }
  if (typeof account !== "string" || !isSolanaAddress(account)) return actionError("`account` must be a Solana wallet address.", 400);

  const proof = await getCallProof(await db(), callId);
  if (!proof) return actionError("No call with that id.", 404);

  try {
    const transaction = await buildMemoTransaction(account, proofMemo(proof.hash));
    return reply({ type: "transaction", transaction, message: `Call #${callId} stamped. Fingerprint ${proof.hash.slice(0, 12)}…` });
  } catch (e) {
    if (e instanceof SolanaRpcError) {
      console.error("stamp transaction could not be built", callId, e);
      return actionError("Solana is not answering right now. Try again in a minute.", 502);
    }
    throw e;
  }
}
