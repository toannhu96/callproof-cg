import { proofHash, proofPayload, type ProofFacts, type ProofPayload } from "@tr/core";
import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { authors, calls, posts, proofs } from "./schema";

export interface CallProof {
  facts: ProofFacts;
  /** The exact object that is hashed, shown on the call page so anyone can recompute it. */
  payload: ProofPayload;
  hash: string;
}

/** The fingerprint of a stored call, or null when the call does not exist. */
export async function getCallProof(db: Db, callId: number): Promise<CallProof | null> {
  const [row] = await db
    .select({ postId: posts.id, text: posts.text, handle: authors.nickname, postTime: calls.postTime, coinId: calls.coinId, direction: calls.direction, entryPrice: calls.entryPrice, entryPriceAt: calls.entryPriceAt })
    .from(calls)
    .innerJoin(posts, eq(posts.id, calls.postId))
    .innerJoin(authors, eq(authors.id, calls.authorId))
    .where(eq(calls.id, callId))
    .limit(1);
  if (!row) return null;
  return { facts: row, payload: proofPayload(row), hash: proofHash(row) };
}

export interface NewProof {
  callId: number;
  hash: string;
  signature: string;
  signer: string;
  cluster: "mainnet-beta" | "devnet";
  slot: number | null;
  blockTime: Date | null;
}

/** Store a proof that was read back from the chain. A signature is stored once; returns false if it already was. */
export async function saveProof(db: Db, proof: NewProof): Promise<boolean> {
  const inserted = await db.insert(proofs).values(proof).onConflictDoNothing().returning({ id: proofs.id });
  return inserted.length > 0;
}

export async function listProofs(db: Db, callId: number) {
  return db.select().from(proofs).where(eq(proofs.callId, callId)).orderBy(proofs.createdAt);
}
