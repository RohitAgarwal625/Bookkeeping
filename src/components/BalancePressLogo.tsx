import { useRef, useState } from "react";
import { BookkeepingLogo } from "./BookkeepingLogo";
import { fetchPiBalance } from "../lib/piBlockchain";

interface BalancePressLogoProps {
  /** Wallet whose live Pi balance is shown while the logo is pressed ("" = none saved). */
  walletAddress: string;
  /**
   * Where the pop-up goes: the on-screen box of an element to cover exactly (Home: the
   * Debit/Credit card). Without it, or when it returns null, the pop-up is centred.
   */
  getAnchorRect?: () => DOMRect | null;
  /** Very slightly bigger logo (Home header). */
  bigger?: boolean;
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
 * The compact Bookkeeping logo; while it is pressed, a pop-up shows only the wallet's live
 * Pi balance, covering the anchor element exactly (or centred). Releasing the press hides it.
 */
export function BalancePressLogo({ walletAddress, getAnchorRect, bigger }: BalancePressLogoProps) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [state, setState] = useState<BalanceState>({ status: "loading" });
  const pressId = useRef(0);
  const address = walletAddress.trim();

  const show = () => {
    setRect(getAnchorRect?.() ?? null);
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

  // Only the number: "…" while loading, "-" when there is no balance to show (no address,
  // wallet not on this network, or the network couldn't be reached).
  const text = !address
    ? "-"
    : state.status === "loading"
      ? "…"
      : state.status === "ok"
        ? `${formatBalance(state.balance)} π`
        : "-";

  const box = (
    <div
      className="bg-white dark:bg-card rounded-2xl flex items-center justify-center text-center p-6"
      style={{
        ...(rect
          ? { position: "fixed", top: rect.top, left: rect.left, width: rect.width, height: rect.height }
          : { width: "calc(min(100vw, 448px) - 48px)", minHeight: "240px" }),
        // Terracotta border (colour unchanged) with its own glowing halo
        boxShadow: "0 0 0 2px #E2725B, 0 0 12px 3px rgba(226,114,91,0.75), 0 0 32px 8px rgba(226,114,91,0.45), 0 10px 30px rgba(0,0,0,0.18)",
        backgroundImage: "linear-gradient(rgba(226,114,91,0.15), rgba(226,114,91,0.15))",
        animation: "balance-pop 0.15s ease-out both",
      }}
    >
      <p
        className="font-bold"
        style={{
          fontSize: "clamp(1.75rem, 9vw, 2.25rem)",
          wordBreak: "break-all",
          // Neon orange number with its own halo
          color: "#FF6A00",
          textShadow: "0 0 4px rgba(255,106,0,0.9), 0 0 12px rgba(255,106,0,0.7), 0 0 24px rgba(255,106,0,0.5)",
        }}
      >
        {text}
      </p>
    </div>
  );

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
        <BookkeepingLogo compact bigger={bigger} />
      </div>

      {open && (
        <div
          className={`fixed inset-0 pointer-events-none ${rect ? "" : "flex items-center justify-center"}`}
          style={{ zIndex: 200 }}
        >
          <style>{`@keyframes balance-pop { 0% { transform: scale(0.96); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }`}</style>
          {box}
        </div>
      )}
    </>
  );
}
