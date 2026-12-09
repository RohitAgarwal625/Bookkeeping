import { useEffect, useState } from "react";
import { X, Zap } from "lucide-react";
import { toast } from "sonner";
import type { FetchPack, FetchPacksResponse, FetchPurchase } from "../types";

interface BuyFetchesSheetProps {
  open: boolean;
  onClose: () => void;
  /** The packs on sale and the user's purchases (from the server). */
  loadFetchPacks: () => Promise<FetchPacksResponse>;
  /** Pays for a pack with Pi; resolves once the fetches are added. Throws on cancel/failure. */
  buyFetchPack: (pack: FetchPack) => Promise<unknown>;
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
export function BuyFetchesSheet({ open, onClose, loadFetchPacks, buyFetchPack }: BuyFetchesSheetProps) {
  const [packs, setPacks] = useState<FetchPack[] | null>(null);
  const [purchases, setPurchases] = useState<FetchPurchase[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);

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

  const handleBuy = async (pack: FetchPack) => {
    if (buying) return;
    setBuying(pack.productId);
    try {
      await buyFetchPack(pack);
      toast.success(`${pack.fetches} fetches added`);
      await reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(/cancel/i.test(msg) ? "Payment cancelled" : msg || "Payment failed. Please try again.");
    } finally {
      setBuying(null);
    }
  };

  return (
    <div className="fixed inset-0 flex items-end justify-center" style={{ zIndex: 120 }}>
      <style>{`@keyframes fetch-sheet-up { 0% { transform: translateY(100%); } 100% { transform: translateY(0); } }`}</style>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/40" onClick={() => !buying && onClose()} />
      <div
        role="dialog"
        aria-label="Buy fetches"
        className="relative w-full bg-white dark:bg-card rounded-t-3xl shadow-2xl dark:border dark:border-border flex flex-col"
        style={{ maxWidth: "448px", maxHeight: "85dvh", animation: "fetch-sheet-up 0.25s ease-out both" }}
      >
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <h3 className="text-lg font-bold text-gray-900 dark:text-foreground">Buy Automatic fetches</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={!!buying}
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-secondary disabled:opacity-40"
            aria-label="Close"
          >
            <X className="w-5 h-5 text-gray-600 dark:text-muted-foreground" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 pb-8 space-y-6">
          <p className="text-xs text-gray-500 dark:text-muted-foreground">
            Fetches are added as soon as your Pi payment completes. They never expire.
          </p>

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
                disabled={!!buying}
                className="w-full min-h-[56px] px-4 rounded-2xl border-[1.5px] border-[#592C16]/20 dark:border-border bg-[#F5EDE6]/40 dark:bg-secondary flex items-center justify-between gap-3 transition-all hover:border-[#592C16] dark:hover:border-[#8A532B] disabled:opacity-60"
              >
                <span className="flex items-center gap-2 text-gray-900 dark:text-foreground font-semibold">
                  <Zap className="w-4 h-4 text-[#8A532B] dark:text-[#EFC8AC]" />
                  {pack.fetches} fetches
                </span>
                <span
                  className="px-4 py-1.5 rounded-full text-white text-sm font-bold"
                  style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
                >
                  {buying === pack.productId ? "Paying…" : `${pack.amount} π`}
                </span>
              </button>
            ))}
          </div>

          {/* Your purchases */}
          <div>
            <h4 className="text-sm font-semibold text-gray-900 dark:text-foreground mb-2">Your purchases</h4>
            {purchases.length === 0 ? (
              <p className="text-xs text-gray-400 dark:text-muted-foreground">No purchases yet.</p>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-border divide-y divide-gray-100 dark:divide-border">
                {purchases.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                    <span className="text-gray-500 dark:text-muted-foreground">{fmtPurchaseDate(p.createdAt)}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-gray-900 dark:text-foreground font-semibold">{p.amount} π</span>
                      <span className="text-[#8A532B] dark:text-[#EFC8AC] font-bold">+{p.fetches}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
