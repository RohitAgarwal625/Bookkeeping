import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Zap } from "lucide-react";
import { toast } from "sonner";
import type { FetchPack, FetchPacksResponse, FetchPurchase } from "../types";

interface BuyFetchesSheetProps {
  open: boolean;
  onClose: () => void;
  /** The packs on sale and the user's purchases (from the server). */
  loadFetchPacks: () => Promise<FetchPacksResponse>;
  /** Pays for a pack with Pi; resolves once the fetches are added. Throws on cancel/failure. */
  buyFetchPack: (pack: FetchPack) => Promise<unknown>;
  /** Refunds a pack (the app sends the Pi back). Throws on failure. */
  refundFetchPurchase: (purchaseId: string) => Promise<unknown>;
  /** Fetches the user has left: a pack can be refunded only while all its fetches are unused. */
  fetchesLeft: number;
}

/** "08 Dec 2026, 4:15 PM" */
function fmtPurchaseDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${date}, ${time}`;
}

/**
 * Bottom sheet on the Automatic screen: the fetch packs to buy with Pi (1 π - 10 fetches, ...)
 * and the user's own purchases. Purchases are app fees, not ledger entries.
 */
/**
 * Close a toast after `ms` even if Sonner paused it. Sonner pauses a toast while the toaster is
 * "expanded" and un-expands only on mouseleave, which never fires on touch screens (Pi Browser):
 * a tap near the refund toast left it on screen until swiped away.
 */
const autoDismiss = (id: string | number, ms = 5000) => {
  window.setTimeout(() => toast.dismiss(id), ms);
};

export function BuyFetchesSheet({ open, onClose, loadFetchPacks, buyFetchPack, refundFetchPurchase, fetchesLeft }: BuyFetchesSheetProps) {
  const [packs, setPacks] = useState<FetchPack[] | null>(null);
  const [purchases, setPurchases] = useState<FetchPurchase[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);
  // Refund: first tap asks to confirm (for a few seconds), second tap refunds.
  const [confirmRefund, setConfirmRefund] = useState<string | null>(null);
  const [refunding, setRefunding] = useState<string | null>(null);
  const busy = !!buying || !!refunding;

  // Slide-down close (tap outside or drag the handle) and the drag itself.
  const [closing, setClosing] = useState(false);
  const [entered, setEntered] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ startY: number; lastY: number; lastT: number; velocity: number } | null>(null);

  useEffect(() => {
    if (open) { setClosing(false); setEntered(false); setDragY(0); setDragging(false); }
  }, [open]);

  const requestClose = () => {
    if (busy || closing) return;
    setClosing(true);
    window.setTimeout(onClose, 230);
  };

  const onHandleDown = (e: PointerEvent<HTMLDivElement>) => {
    if (busy || closing) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, lastY: e.clientY, lastT: e.timeStamp, velocity: 0 };
    setDragging(true);
  };
  const onHandleMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.velocity = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    setDragY(Math.max(0, e.clientY - d.startY));
  };
  const onHandleUp = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    // Far enough or flicked down: close; otherwise spring back.
    if (d.lastY - d.startY > 100 || d.velocity > 0.5) requestClose();
    else setDragY(0);
  };

  useEffect(() => {
    if (!confirmRefund) return;
    const t = window.setTimeout(() => setConfirmRefund(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmRefund]);

  const reload = async () => {
    try {
      const res = await loadFetchPacks();
      setPacks(res.packs);
      setPurchases(res.purchases);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  };

  useEffect(() => {
    if (open) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleRefund = async (p: FetchPurchase) => {
    if (busy) return;
    // "Check refund" (a refund already started) runs at once: nothing new is sent, so no confirm step.
    if (p.refundStatus !== "pending" && confirmRefund !== p.id) {
      setConfirmRefund(p.id);
      return;
    }
    setConfirmRefund(null);
    setRefunding(p.id);
    try {
      await refundFetchPurchase(p.id);
      autoDismiss(toast.success(`${p.amount} π refunded to your Pi wallet`));
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : "Refund failed. Please try again later.";
      autoDismiss(toast.error(msg));
    } finally {
      setRefunding(null);
      await reload();
    }
  };

  const handleBuy = async (pack: FetchPack) => {
    if (busy) return;
    setBuying(pack.productId);
    try {
      await buyFetchPack(pack);
      toast.success(`${pack.fetches} fetches added`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(/cancel/i.test(msg) ? "Payment cancelled" : msg || "Payment failed. Please try again.");
    } finally {
      setBuying(null);
      // Also after an error: the payment may still have gone through (the list and the count reload).
      await reload();
    }
  };

  return (
    <div className="fixed inset-0 flex items-end justify-center" style={{ zIndex: 120 }}>
      <style>{`@keyframes fetch-sheet-up { 0% { transform: translateY(100%); } 100% { transform: translateY(0); } }`}</style>
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/40"
        style={{ opacity: closing ? 0 : 1, transition: "opacity 0.23s ease-in" }}
        onClick={requestClose}
      />
      <div
        role="dialog"
        aria-label="Top-Up"
        className="relative w-full bg-white dark:bg-card rounded-t-3xl shadow-2xl dark:border dark:border-border flex flex-col"
        onAnimationEnd={() => setEntered(true)}
        style={{
          maxWidth: "448px",
          maxHeight: "85dvh",
          animation: entered ? undefined : "fetch-sheet-up 0.25s ease-out both",
          transform: closing ? "translateY(100%)" : `translateY(${dragY}px)`,
          transition: dragging ? "none" : closing ? "transform 0.23s ease-in" : "transform 0.2s ease-out",
        }}
      >
        {/* Grey handle: drag it down to close the sheet */}
        <div
          className="pt-3 pb-1 flex justify-center cursor-grab active:cursor-grabbing"
          style={{ touchAction: "none" }}
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          aria-hidden="true"
        >
          <div className="w-10 h-1.5 rounded-full bg-gray-300 dark:bg-gray-600" />
        </div>
        <div className="px-6 pt-2 pb-3">
          <h3 className="text-lg font-bold text-center text-gray-900 dark:text-foreground">Top-Up</h3>
        </div>

        <div className="overflow-y-auto px-6 pb-8 space-y-6">
          {/* Packs */}
          <div className="space-y-2">
            {packs === null && !loadError && (
              <p className="text-sm text-center text-gray-400 dark:text-muted-foreground py-6">Loading…</p>
            )}
            {loadError && (
              <button
                type="button"
                onClick={() => void reload()}
                className="w-full py-3 rounded-xl text-sm font-semibold text-gray-600 dark:text-muted-foreground bg-gray-100 dark:bg-secondary"
              >
                Couldn't load the packs. Tap to try again.
              </button>
            )}
            {packs?.map((pack) => (
              <button
                key={pack.productId}
                type="button"
                onClick={() => void handleBuy(pack)}
                disabled={busy}
                className="w-full min-h-[56px] px-4 rounded-2xl border-[1.5px] border-[#592C16]/20 dark:border-border bg-[#F5EDE6]/40 dark:bg-secondary flex items-center justify-between gap-3 transition-all hover:border-[#592C16] dark:hover:border-[#8A532B] disabled:opacity-60"
              >
                <span className="flex items-center gap-2 text-gray-900 dark:text-foreground font-semibold">
                  <Zap className="w-4 h-4 text-[#B55A38]" />
                  {pack.fetches} fetches
                </span>
                <span
                  className="px-4 py-1.5 rounded-full text-white text-sm font-bold"
                  style={{ background: "#B55A38" }}
                >
                  {buying === pack.productId ? "Paying…" : `${pack.amount} π`}
                </span>
              </button>
            ))}
          </div>

          <p className="text-xs text-gray-500 dark:text-muted-foreground">
            Automatic Fetch credits are added instantly upon the receipt of your Pi payment and they come with lifetime validity.
          </p>

          <div className="h-px bg-black dark:bg-gray-500" />

          {/* Your purchases */}
          <div>
            <h4 className="text-sm font-semibold text-center text-gray-900 dark:text-foreground mb-2">Orders</h4>
            {purchases.length === 0 ? (
              <p className="text-xs text-gray-400 dark:text-muted-foreground">No purchases yet.</p>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-border divide-y divide-gray-100 dark:divide-border">
                {purchases.map((p) => {
                  // Refundable only while all of the pack's fetches are still unused.
                  const unused = fetchesLeft >= p.fetches;
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                      <span className="text-gray-500 dark:text-muted-foreground">{fmtPurchaseDate(p.createdAt)}</span>
                      <span className="flex items-center gap-3">
                        <span className={`font-semibold ${p.refundStatus === "refunded" ? "line-through text-gray-400 dark:text-muted-foreground" : "text-gray-900 dark:text-foreground"}`}>{p.amount} π</span>
                        <span className={`font-bold ${p.refundStatus ? "line-through text-gray-400 dark:text-muted-foreground" : "text-[#8A532B] dark:text-[#EFC8AC]"}`}>+{p.fetches}</span>
                        {p.refundStatus === "refunded" ? (
                          <span className="min-w-[72px] text-right text-gray-400 dark:text-muted-foreground font-semibold">Refunded</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRefund(p)}
                            disabled={busy || (p.refundStatus !== "pending" && !unused)}
                            title={p.refundStatus !== "pending" && !unused ? "Some of these fetches are already used" : undefined}
                            className={`min-w-[72px] min-h-[44px] px-2 rounded-lg font-bold text-right disabled:opacity-40 ${confirmRefund === p.id ? "text-[#B55A38]" : "text-[#592C16] dark:text-[#EFC8AC]"}`}
                          >
                            {refunding === p.id
                              ? "Refunding…"
                              : p.refundStatus === "pending"
                                ? "Check refund"
                                : confirmRefund === p.id
                                  ? "Confirm?"
                                  : "Refund"}
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
