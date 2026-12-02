import { useRef, useState } from "react";
import { BookkeepingLogo } from "./BookkeepingLogo";
import { fetchPiBalance, PI_NETWORK } from "../lib/piBlockchain";

interface BalancePressLogoProps {
  /** Wallet whose live Pi balance is shown while the logo is pressed ("" = none saved). */
  walletAddress: string;
  /** Whose wallet it is, shown under the balance ("Your wallet", or the contact's name). */
  ownerLabel: string;
  /** Shown instead of a balance when there's no wallet address. */
  noAddressText: string;
}

type BalanceState =
  | { status: "loading" }
  | { status: "ok"; balance: string }
  | { status: "missing" | "unknown" };

/** Balances are reused for a short while so repeated presses don't hit the network each time. */
const CACHE_MS = 30 * 1000;
const cache = new Map<string, { at: number; state: BalanceState }>();

/** "1234.5000000" -> "1,234.50" (2 to 7 decimals, Indian grouping like the Home card). */
function formatBalance(balance: string): string {
  const n = Number(balance);
  if (!Number.isFinite(n)) return balance;
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 7 });
}

/**
 * The compact Bookkeeping logo; while it is pressed, a pop-up the size of the Home
 * Debit/Credit card shows the wallet's live Pi balance. Releasing the press hides it.
 */
export function BalancePressLogo({ walletAddress, ownerLabel, noAddressText }: BalancePressLogoProps) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<BalanceState>({ status: "loading" });
  const pressId = useRef(0);
  const address = walletAddress.trim();

  const show = () => {
    setOpen(true);
    if (!address) return;
    const hit = cache.get(address);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      setState(hit.state);
      return;
    }
    const id = ++pressId.current;
    setState({ status: "loading" });
    void fetchPiBalance(address).then((res) => {
      const next: BalanceState = res.status === "ok" ? { status: "ok", balance: res.balance } : { status: res.status };
      if (res.status !== "unknown") cache.set(address, { at: Date.now(), state: next });
      if (pressId.current === id) setState(next);
    });
  };
  const hide = () => setOpen(false);

  const networkName = PI_NETWORK === "testnet" ? "Pi Testnet" : "Pi Mainnet";

  return (
    <>
      <div
        onPointerDown={(e) => { e.preventDefault(); show(); }}
        onPointerUp={hide}
        onPointerLeave={hide}
        onPointerCancel={hide}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        className="flex-shrink-0"
        style={{ userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", touchAction: "none" }}
        aria-label="Press and hold to see the Pi wallet balance"
      >
        <BookkeepingLogo compact />
      </div>

      {open && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/30 pointer-events-none" style={{ zIndex: 200 }}>
          <style>{`@keyframes balance-pop { 0% { transform: scale(0.9); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }`}</style>
          {/* Same width and padding as the Home Debit/Credit card; terracotta highlight like a tapped ledger row */}
          <div
            className="bg-white dark:bg-card rounded-2xl p-6 shadow-lg flex flex-col items-center justify-center text-center"
            style={{
              width: "calc(min(100vw, 448px) - 48px)",
              minHeight: "240px",
              boxShadow: "0 0 0 2px #E2725B, 0 10px 30px rgba(0,0,0,0.18)",
              backgroundImage: "linear-gradient(rgba(226,114,91,0.15), rgba(226,114,91,0.15))",
              animation: "balance-pop 0.15s ease-out both",
            }}
          >
            <p className="text-xs uppercase tracking-wider font-bold text-[#B55A38] mb-2">Pi Wallet Balance</p>
            {!address ? (
              <p className="text-sm font-medium text-gray-700 dark:text-foreground px-2">{noAddressText}</p>
            ) : state.status === "loading" ? (
              <p className="text-sm text-gray-500 dark:text-muted-foreground">Loading…</p>
            ) : state.status === "ok" ? (
              <p className="font-bold text-gray-900 dark:text-foreground flex items-baseline justify-center gap-1.5" style={{ fontSize: "clamp(1.75rem, 9vw, 2.25rem)" }}>
                <span style={{ wordBreak: "break-all" }}>{formatBalance(state.balance)}</span>
                <span>π</span>
              </p>
            ) : state.status === "missing" ? (
              <p className="text-sm font-medium text-gray-700 dark:text-foreground px-2">This wallet isn&rsquo;t on {networkName} yet.</p>
            ) : (
              <p className="text-sm font-medium text-gray-700 dark:text-foreground px-2">Couldn&rsquo;t load the balance. Check your connection.</p>
            )}
            {address && (
              <>
                <p className="text-sm text-gray-700 dark:text-foreground font-semibold mt-3 truncate max-w-full">{ownerLabel}</p>
                <p className="text-xs text-gray-400 dark:text-muted-foreground font-mono mt-1">
                  {address.length > 10 ? `${address.slice(0, 5)}.....${address.slice(-5)}` : address}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
