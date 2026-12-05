"use client";

import { getWallets } from "@wallet-standard/app";
import { base58Encode } from "@tr/core/base58";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const CONNECT = "standard:connect";
const SIGN_AND_SEND = "solana:signAndSendTransaction";
/** Wallets supply their icon as a data URL; nothing else is rendered. */
const WALLET_ICON = /^data:image\/(png|webp|jpeg|gif|svg\+xml);base64,/;

interface WalletAccount {
  address: string;
}
/** The parts of a Wallet Standard wallet this button uses. */
interface StampWallet {
  name: string;
  icon?: string;
  chains: readonly string[];
  features: Record<string, unknown>;
}
type ConnectFeature = { connect: () => Promise<{ accounts: readonly WalletAccount[] }> };
type SignAndSendFeature = { signAndSendTransaction: (input: { account: WalletAccount; transaction: Uint8Array; chain: string }) => Promise<readonly { signature: Uint8Array }[]> };

type Status = { tone: "info" | "error" | "done"; text: string } | null;

function canStamp(wallet: StampWallet, chain: string): boolean {
  return CONNECT in wallet.features && SIGN_AND_SEND in wallet.features && wallet.chains.includes(chain);
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function postJson<T>(url: string, body: unknown): Promise<{ ok: boolean; data: Partial<T> & { message?: string } }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  // An error page from a proxy is not JSON; report it as a plain failure.
  const data = (await res.json().catch(() => ({ message: `The server answered HTTP ${res.status}.` }))) as Partial<T> & { message?: string };
  return { ok: res.ok, data };
}

/**
 * Stamp a call's fingerprint on Solana from a browser wallet.
 *
 * The transaction comes from this site's own Solana Action, the wallet signs and
 * sends it, and the server then reads it back from the chain before showing it.
 */
export function StampButton({ callId, chain, clusterLabel }: { callId: number; chain: string; clusterLabel: string }) {
  const router = useRouter();
  const [wallets, setWallets] = useState<StampWallet[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  /** A transaction the wallet already sent but the server has not confirmed yet: verified again without paying twice. */
  const [unverified, setUnverified] = useState<string | null>(null);

  async function verify(signature: string) {
    setStatus({ tone: "info", text: "Reading the transaction back from Solana…" });
    const saved = await postJson<{ ok: boolean }>(`/api/v1/calls/${callId}/proofs`, { signature });
    if (!saved.ok) throw new Error(saved.data.message ?? "The stamp could not be verified.");
    setUnverified(null);
    setStatus({ tone: "done", text: "Stamped and verified on chain." });
    router.refresh();
  }

  async function verifyAgain() {
    if (busy || !unverified) return;
    setBusy(true);
    try {
      await verify(unverified);
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : "The stamp could not be verified." });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const registry = getWallets();
    const refresh = () => setWallets((registry.get() as unknown as StampWallet[]).filter((w) => canStamp(w, chain)));
    refresh();
    const offRegister = registry.on("register", refresh);
    const offUnregister = registry.on("unregister", refresh);
    return () => {
      offRegister();
      offUnregister();
    };
  }, [chain]);

  async function stamp(wallet: StampWallet) {
    if (busy) return;
    setBusy(true);
    try {
      setStatus({ tone: "info", text: `Connecting to ${wallet.name}…` });
      const { accounts } = await (wallet.features[CONNECT] as ConnectFeature).connect();
      const account = accounts[0];
      if (!account) throw new Error("The wallet shared no account.");

      setStatus({ tone: "info", text: "Preparing the memo transaction…" });
      const action = await postJson<{ transaction?: string }>(`/api/actions/stamp/${callId}`, { account: account.address });
      if (!action.ok || !action.data.transaction) throw new Error(action.data.message ?? "The transaction could not be prepared.");

      setStatus({ tone: "info", text: `Approve the transaction in ${wallet.name}…` });
      const [sent] = await (wallet.features[SIGN_AND_SEND] as SignAndSendFeature).signAndSendTransaction({ account, transaction: decodeBase64(action.data.transaction), chain });
      if (!sent) throw new Error("The wallet returned no signature.");

      const signature = base58Encode(sent.signature);
      setUnverified(signature);
      await verify(signature);
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : "The stamp did not go through." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div aria-busy={busy}>
      {wallets.length === 0 ? (
        <p className="text-sm text-ink-2">No Solana wallet was found in this browser. Install one (for example Phantom, Solflare or Backpack) and set it to {clusterLabel}, or use the Action link below in any Blink-aware wallet.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {wallets.map((wallet) => (
            <li key={wallet.name}>
              <button type="button" disabled={busy} onClick={() => stamp(wallet)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-60">
                {wallet.icon && WALLET_ICON.test(wallet.icon) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={wallet.icon} alt="" width={18} height={18} className="size-[18px] rounded" />
                ) : null}
                Stamp with {wallet.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {unverified ? (
        <button type="button" disabled={busy} onClick={verifyAgain} className="mt-2 inline-flex h-9 items-center rounded-lg bg-neutral-soft px-3 text-sm font-semibold text-ink hover:bg-border-strong disabled:opacity-60">
          Verify the sent transaction again
        </button>
      ) : null}
      <p role="status" aria-live="polite" className={`mt-2 min-h-5 text-sm ${status?.tone === "error" ? "text-bad" : status?.tone === "done" ? "text-good" : "text-ink-2"}`}>
        {status?.text}
      </p>
    </div>
  );
}
