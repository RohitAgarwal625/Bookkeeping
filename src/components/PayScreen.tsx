import { ArrowLeft, Search, Check, X, CheckCircle, XCircle, Home, Lock, UserPlus, BookOpen } from "lucide-react";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import { Contact, getInitials, PaymentIntent, Transaction } from "../types";
import { InviteModal } from "./InviteModal";
import { useDarkMode } from "../contexts/DarkModeContext";
import { ApiError } from "../lib/api";
import { usePaymentIntents } from "../hooks/useBookkeeping";
import piWalletRefer from "../assets/Piwalletrefer.jpeg";
import {
  openPiWalletPayRequest, shortHash,
  PendingWalletPayment, loadPendingWalletPayment, savePendingWalletPayment, clearPendingWalletPayment, WALLET_POLL_LIMIT_MS,
} from "../lib/piWalletPay";

interface PayScreenProps {
  onBack: () => void;
  contacts?: Contact[];
  prefilledAddress?: string;
  onAddressUsed?: () => void;
  /** "Add Contact" for an address that isn't saved yet; gets the entered/scanned address. */
  onAddPioneer?: (walletAddress: string) => void;
  onNavigateToLedger?: (customerName: string, newTransactions?: Transaction[]) => void;
  /** The server confirmed the payment and saved it to the ledger: refresh contacts and totals. */
  onPaymentConfirmed?: (customerName: string, contactId: string, intent?: PaymentIntent) => void | Promise<void>;
  /** The user's own Pi wallet address (Settings → Profile); the server needs it to find the payment on the blockchain. */
  userWalletAddress?: string;
  onOpenSettings?: () => void;
  /** In-app payments still to send to earn 1 free fetch (signed-in users only). */
  paymentsToNextFetch?: number;
}

type ScreenState = "form" | "success";
/** Live blockchain status shown on the Done screen ("expired" is shown as Failed). */
type LiveStatus = "pending" | "confirmed" | "failed" | "expired";

const POLL_MS = 8000;
const POLL_LIMIT_MS = WALLET_POLL_LIMIT_MS;
/** After the Pi Wallet "opened": show the Done screen anyway if the app never went to the background. */
const RETURN_FALLBACK_MS = 5000;

const GRADIENT = "linear-gradient(to right, #592C16, #8A532B)";
// Done screen badge while the payment is still being checked: terracotta.
const TERRACOTTA_GRADIENT = "linear-gradient(to right, #B55A38, #D27A55)";
const AMOUNT_PRESETS = ["3.14", "10", "50", "100", "500", "1000"];
// Max 7 digits before and 7 after the decimal point (largest 9999999.9999999).
const AMOUNT_INPUT_PATTERN = /^\d{0,7}(\.\d{0,7})?$/;
/** Pi has 7 decimal places; the server rejects more. */
const AMOUNT_PATTERN = /^\d+(\.\d{1,7})?$/;
/** A Pi amount as plain text with up to 7 decimals (no exponent, no trailing zeros). */
const formatPi = (n: number) => n.toFixed(7).replace(/\.?0+$/, "");
/** localStorage flag: the user ticked "Do not show again" and tapped OK on the Pi Wallet redirect notice. */
const HIDE_PAY_NOTICE_KEY = "bk_hide_pay_notice";
const isPayNoticeHidden = () => {
  try { return localStorage.getItem(HIDE_PAY_NOTICE_KEY) === "1"; } catch { return false; }
};

export function PayScreen({ onBack, contacts, prefilledAddress, onAddressUsed, onAddPioneer, onNavigateToLedger, onPaymentConfirmed, userWalletAddress, onOpenSettings, paymentsToNextFetch }: PayScreenProps) {
  const contactList = contacts || [];
  const intents = usePaymentIntents();

  // A payment still being waited for (its intent is saved before opening the Pi Wallet, which can
  // reload the app) brings the screen straight back to the Done screen with its live status.
  // Arriving from a QR scan opens the form for the scanned person instead; the pending payment
  // stays saved (it resumes the next time Pay opens without a scanned address).
  const [restored] = useState<PendingWalletPayment | null>(() => (prefilledAddress ? null : loadPendingWalletPayment()));
  const [publicKey, setPublicKey] = useState("");
  const [pioneerQuery, setPioneerQuery] = useState("");
  const [paidRecipientName, setPaidRecipientName] = useState(restored?.contactName ?? "");
  const [amount, setAmount] = useState(restored?.amountText ?? "");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [screen, setScreen] = useState<ScreenState>(restored ? "success" : "form");
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("pending");
  const [isPublicKeyFocused, setIsPublicKeyFocused] = useState(false);
  // Waiting for the server to find the Pi Wallet payment on the blockchain
  const [walletOpened, setWalletOpened] = useState(true);
  const [isChecking, setIsChecking] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [paidTxHash, setPaidTxHash] = useState("");
  // "This person isn't on the app yet" pop-up (the name of the person being paid).
  const [inviteName, setInviteName] = useState<string | null>(null);
  // Notice shown once the payment is started (receiver is on the app): it is made outside the
  // app, in the Pi Wallet; OK opens the wallet.
  const [payNotice, setPayNotice] = useState<{ contact: Contact; intent: PaymentIntent; amountText: string } | null>(null);
  // "Do not show again" checkbox on that notice: saved only when ticked and OK is tapped.
  const [hidePayNoticeTicked, setHidePayNoticeTicked] = useState(false);
  const payTarget = useRef<PendingWalletPayment | null>(restored);
  const checking = useRef(false);

  const { isDarkMode: isDark } = useDarkMode();

  // Amount: the number (and the π, which is 0.82 of its size) shrinks to fit the row, so on a narrow phone
  // "0.0000001" or a long amount never runs into the π or gets cut off. The grey 0.0000001 is the
  // measured text itself (not the input's placeholder), so what is measured is what is shown.
  // It shrinks step by step until it really fits: phones with a larger text size (Pi Browser on
  // Android) scale every font, so one size computed from the first measurement could still overflow.
  const amountRowRef = useRef<HTMLDivElement>(null);
  const amountTextRef = useRef<HTMLSpanElement>(null);
  const amountPiRef = useRef<HTMLSpanElement>(null);
  const [amountFitPx, setAmountFitPx] = useState<number | null>(null);
  const [amountRowTick, setAmountRowTick] = useState(0);
  // A new amount or a new row width starts again from the full size (so a shorter amount grows back).
  useLayoutEffect(() => {
    setAmountFitPx(null);
  }, [amount, screen, amountRowTick]);
  useLayoutEffect(() => {
    const row = amountRowRef.current, text = amountTextRef.current, pi = amountPiRef.current;
    if (!row || !text || !pi) return;
    const textW = text.offsetWidth;
    if (!textW) return;
    // The number and both π slots (π + its 8px gap, each side) scale together with the font size.
    const scaled = textW + 2 * pi.offsetWidth;
    const avail = row.clientWidth - 2 * 8 - 4;
    if (scaled <= avail) return;
    const current = amountFitPx ?? parseFloat(getComputedStyle(text).fontSize);
    // At least 1px smaller each step, so this always ends (at 16px at the latest).
    const next = Math.max(16, Math.min(current - 1, Math.floor((current * avail) / scaled)));
    if (next !== amountFitPx) setAmountFitPx(next);
  }, [amount, screen, amountFitPx, amountRowTick]);
  useEffect(() => {
    const row = amountRowRef.current;
    if (!row) return;
    let lastWidth = row.clientWidth;
    const bump = () => setAmountRowTick((t) => t + 1);
    // Only a width change matters (the row's height follows the font size).
    const ro = new ResizeObserver(() => {
      if (row.clientWidth !== lastWidth) {
        lastWidth = row.clientWidth;
        bump();
      }
    });
    ro.observe(row);
    void document.fonts?.ready.then(bump);
    return () => ro.disconnect();
  }, [screen]);

  // ── Helpers ────────────────────────────────────────────────────────────
  const findByAddress = (addr: string) =>
    contactList.find(
      (c) => c.piWalletAddress.trim().toLowerCase() === addr.trim().toLowerCase()
    ) ?? null;

  // The contact whose wallet address matches the typed Public key (source of truth)
  const matchedContact = publicKey.trim() ? findByAddress(publicKey) : null;
  const isVerified = matchedContact !== null;
  const recipientName = matchedContact?.name ?? "";

  // Pay requires: an address present + that address belongs to a saved contact + amount > 0
  const hasAmount = amount !== "" && Number(amount) > 0;
  const canPay = isVerified && hasAmount && !isStarting;

  // ── Prefill from QR scan (drops into Public key, auto-fills Pioneer if saved) ──
  useEffect(() => {
    if (prefilledAddress) {
      setPublicKey(prefilledAddress);
      const match = findByAddress(prefilledAddress);
      setPioneerQuery(match ? match.name : "");
      onAddressUsed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefilledAddress]);

  // ── Linked field handlers ──────────────────────────────────────────────
  const handlePublicKeyChange = (value: string) => {
    setPublicKey(value);
    const match = findByAddress(value);
    // Auto-fill / clear the Pioneer to stay in sync with the address
    setPioneerQuery(match ? match.name : "");
  };

  const handleSelectPioneer = (contact: Contact) => {
    setPublicKey(contact.piWalletAddress);
    setPioneerQuery(contact.name);
    setIsDropdownOpen(false);
    (document.activeElement as HTMLElement)?.blur();
  };

  const handlePioneerSearchChange = (value: string) => {
    setPioneerQuery(value);
    setPublicKey("");
    setIsDropdownOpen(true);
  };

  // Close dropdown on blur — delay so onMouseDown on contact fires first
  const handlePioneerBlur = () => {
    setTimeout(() => setIsDropdownOpen(false), 150);
  };

  const filteredContacts = contactList.filter((c) =>
    c.name.toLowerCase().includes(pioneerQuery.toLowerCase())
  );

  const resetForm = () => {
    payTarget.current = null;
    clearPendingWalletPayment();
    setPaidTxHash("");
    setScreen("form");
    setPublicKey("");
    setPioneerQuery("");
    setPaidRecipientName("");
    setAmount("");
    setIsDropdownOpen(false);
  };

  const askForOwnWallet = () => {
    toast.error("Add your own Pi wallet address in Settings → Profile first, so the app can confirm your payment.", {
      action: onOpenSettings ? { label: "Settings", onClick: onOpenSettings } : undefined,
    });
  };

  // Pay: create the payment intent on the server (it checks the receiver is on the app), then open
  // the Pi Wallet with the contact's address filled in (the amount is typed there) and wait until
  // the server finds that payment on the blockchain. Nothing is saved before that.
  const handlePay = async () => {
    if (!matchedContact || isStarting) return;
    if (!userWalletAddress) {
      askForOwnWallet();
      return;
    }
    const amountText = amount.trim();
    if (!AMOUNT_PATTERN.test(amountText) || !(Number(amountText) > 0)) {
      toast.error("Enter an amount greater than 0 with at most 7 decimal places.");
      return;
    }
    const contact = matchedContact;
    setIsStarting(true);
    let intent: PaymentIntent;
    try {
      // The typed string, not a float: the server stores it exactly.
      const res = await intents.create({ receiverAddress: contact.piWalletAddress, amount: amountText, contactId: contact.id });
      intent = res.intent;
    } catch (err) {
      if (err instanceof ApiError && err.code === "RECEIVER_NOT_ON_APP") {
        setInviteName(contact.name);
      } else if (err instanceof ApiError && err.code === "SENDER_WALLET_MISSING") {
        askForOwnWallet();
      } else if (err instanceof ApiError && err.code === "SELF_PAYMENT") {
        toast.error("This is your own wallet address. You can't pay yourself.");
      } else if (err instanceof ApiError && err.status === 0) {
        toast.error("Couldn't reach the server. Check your connection and try again.");
      } else {
        toast.error(err instanceof Error ? err.message : "Couldn't start the payment. Please try again.");
      }
      return;
    } finally {
      setIsStarting(false);
    }

    // The receiver is on the app: explain the Pi Wallet redirect first; OK continues below.
    // Skipped once the user ticked "Do not show again" and tapped OK.
    if (isPayNoticeHidden()) {
      void continueToWallet(contact, intent, amountText);
      return;
    }
    setHidePayNoticeTicked(false);
    setPayNotice({ contact, intent, amountText });
  };

  /**
   * Resolves once the user is back in the app after the Pi Wallet opened: the page went hidden
   * and is visible again. If it never goes hidden within a few seconds (the wallet didn't take
   * over the screen), resolves anyway so the user isn't left without the Done screen.
   */
  const waitForReturnFromWallet = () =>
    new Promise<void>((resolve) => {
      let wentHidden = document.visibilityState === "hidden";
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(fallback);
        document.removeEventListener("visibilitychange", onChange);
        window.removeEventListener("pageshow", onShow);
        resolve();
      };
      const onChange = () => {
        if (document.visibilityState === "hidden") wentHidden = true;
        else if (wentHidden) finish();
      };
      const onShow = () => { if (wentHidden) finish(); };
      const fallback = window.setTimeout(() => { if (!wentHidden) finish(); }, RETURN_FALLBACK_MS);
      document.addEventListener("visibilitychange", onChange);
      window.addEventListener("pageshow", onShow);
    });

  /**
   * OK on the notice: open the Pi Wallet, and show the Done screen (live status, Pending at
   * first) only once the user comes back from it. If the wallet can't be opened, show it now.
   */
  const continueToWallet = async (contact: Contact, intent: PaymentIntent, amountText: string) => {
    setPaidRecipientName(contact.name);
    setPaidTxHash("");
    setLiveStatus("pending");
    const target: PendingWalletPayment = {
      intentId: intent.id,
      contactId: contact.id,
      contactName: contact.name,
      contactAddress: contact.piWalletAddress,
      amountText,
      startedAt: Date.now(),
    };
    payTarget.current = target;
    savePendingWalletPayment(target); // before leaving the app: the Pi Browser may reload it
    setAmount(amountText);

    const opened = await openPiWalletPayRequest(contact.piWalletAddress);
    setWalletOpened(opened);
    if (opened) await waitForReturnFromWallet();
    // Cancelled or replaced meanwhile: don't show the Done screen for it.
    if (payTarget.current !== target) return;
    setScreen("success");
    if (!opened) {
      try {
        await navigator.clipboard.writeText(contact.piWalletAddress);
        toast("Couldn't open the Pi Wallet here. The address is copied: open your Pi Wallet and send the payment.");
      } catch {
        toast("Couldn't open the Pi Wallet here. Open your Pi Wallet and send the payment to the address shown.");
      }
    }
  };

  /** Show the intent's latest status on the Done screen (cancelled goes back to the form). */
  const finishIntent = (target: PendingWalletPayment, intent: PaymentIntent) => {
    if (payTarget.current !== target) return; // cancelled (or already confirmed) meanwhile
    if (intent.status === "confirmed") {
      // payTarget is cleared first, so a later check can't confirm (and refresh) twice.
      payTarget.current = null;
      clearPendingWalletPayment();
      setPaidRecipientName(target.contactName);
      // The amount actually sent on the chain (may differ from the typed one: it is typed again in the Pi Wallet).
      setAmount(intent.amount != null ? formatPi(intent.amount) : target.amountText);
      setPaidTxHash(shortHash(intent.txHash));
      setLiveStatus("confirmed");
      setScreen("success");
      void Promise.resolve(onPaymentConfirmed?.(target.contactName, target.contactId, intent)).catch((err) =>
        console.error("Refresh after a confirmed payment failed:", err)
      );
    } else if (intent.status === "expired") {
      // Not found on the Pi blockchain within the hour: shown as Failed, nothing more to wait for.
      payTarget.current = null;
      clearPendingWalletPayment();
      setLiveStatus("expired");
      setScreen("success");
    } else if (intent.status === "failed") {
      // The transaction is on the Pi blockchain but failed: no Pi was sent and nothing was added
      // to the ledger. Keep waiting: a successful retry in the wallet within the hour still confirms it.
      setLiveStatus("failed");
      setScreen("success");
    } else if (intent.status === "cancelled") {
      payTarget.current = null;
      clearPendingWalletPayment();
      setScreen("form");
      toast("This payment was cancelled (a newer payment to the same person replaced it).");
    }
  };

  // Ask the server about the payment. `mode`: "poll" reads the intent (the server's background job
  // checks the blockchain), "check" asks the server to check the blockchain now.
  const checkForPayment = async (mode: "poll" | "check", manual: boolean) => {
    const target = payTarget.current;
    if (!target || checking.current) return;
    checking.current = true;
    if (manual) setIsChecking(true);
    try {
      const { intent } = mode === "check" ? await intents.check(target.intentId) : await intents.get(target.intentId);
      if (payTarget.current !== target) return; // cancelled meanwhile
      if (intent.status === "pending") {
        if (manual) toast("Payment not found on the Pi blockchain yet. It can take a few seconds after you confirm it in the Pi Wallet.");
        return;
      }
      if (manual && intent.status === "failed") toast("This payment still shows as failed on the Pi blockchain. If you retry it in the Pi Wallet, it will update here.");
      finishIntent(target, intent);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // Not this account's payment (e.g. signed in as someone else after a reload).
        if (payTarget.current === target) {
          payTarget.current = null;
          clearPendingWalletPayment();
          setScreen("form");
          if (manual) toast.error("This payment couldn't be found. Please start it again.");
        }
      } else if (err instanceof ApiError && err.status === 429) {
        if (manual) toast("Checked a moment ago. Please wait a few seconds and try again.");
      } else if (err instanceof ApiError && err.status === 401) {
        if (manual) toast.error("Please sign in with Pi again to check this payment.");
      } else {
        if (manual) toast.error("Couldn't reach the server. Check your connection and try again.");
        console.error("Payment check failed:", err);
      }
    } finally {
      checking.current = false;
      if (manual) setIsChecking(false);
    }
  };

  // Always call the latest checkForPayment (it reads the latest props, e.g. onPaymentConfirmed).
  const checkRef = useRef(checkForPayment);
  checkRef.current = checkForPayment;

  // Poll the intent while waiting; ask for a blockchain check right away on mount and whenever
  // the user returns from the Pi Wallet.
  // Waiting = on the Done screen and not finished (pending, or failed but still within the hour).
  const isWaiting = screen === "success" && (liveStatus === "pending" || liveStatus === "failed");
  useEffect(() => {
    if (!isWaiting) return;
    const withinLimit = () => {
      const target = payTarget.current;
      return !!target && Date.now() - target.startedAt <= POLL_LIMIT_MS;
    };
    const poll = () => { if (withinLimit()) void checkRef.current("poll", false); };
    const checkNow = () => { if (withinLimit()) void checkRef.current("check", false); };
    checkNow();
    const id = window.setInterval(poll, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") checkNow(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", checkNow);
    window.addEventListener("focus", checkNow);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", checkNow);
      window.removeEventListener("focus", checkNow);
    };
  }, [isWaiting]);

  const cancelWaiting = async () => {
    const target = payTarget.current;
    if (!target || isCancelling) return;
    setIsCancelling(true);
    try {
      const { intent } = await intents.cancel(target.intentId);
      if (intent.status === "confirmed") { finishIntent(target, intent); return; }
    } catch (err) {
      // The server checks the chain before cancelling; if it couldn't, nothing was cancelled.
      if (err instanceof ApiError && err.code === "CHAIN_UNAVAILABLE") {
        toast.error("Couldn't check the Pi blockchain, so the payment wasn't cancelled. Try again.");
        return;
      }
      // Not pending any more (e.g. confirmed a moment ago): show what it became.
      if (err instanceof ApiError && err.status !== 0 && err.status !== 404) {
        try {
          const { intent } = await intents.get(target.intentId);
          if (intent.status === "confirmed") { finishIntent(target, intent); return; }
        } catch { /* fall through: leave the waiting screen */ }
      } else if (err instanceof ApiError && err.status === 0) {
        toast.error("Couldn't reach the server, so the payment wasn't cancelled. Check your connection and try again.");
        return;
      }
    } finally {
      setIsCancelling(false);
    }
    if (payTarget.current !== target) return;
    payTarget.current = null;
    clearPendingWalletPayment();
    setScreen("form");
  };

  const reopenWallet = async () => {
    const target = payTarget.current;
    if (!target) return;
    const opened = await openPiWalletPayRequest(target.contactAddress);
    setWalletOpened(opened);
    if (!opened) toast("Couldn't open the Pi Wallet here. Open it yourself and send the payment.");
  };

  // ── Success Screen ─────────────────────────────────────────────────────
  if (screen === "success") {
    const isConfirmed = liveStatus === "confirmed";
    const isFailed = liveStatus === "failed" || liveStatus === "expired";
    // Check / Reopen / Cancel while the payment can still change (pending, or failed within the hour).
    const canStillChange = liveStatus === "pending" || liveStatus === "failed";
    return (
      <div className="bg-background relative" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Soft on-theme glow */}
        <div
          className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full blur-3xl opacity-30 pointer-events-none"
          style={{ background: GRADIENT }}
        />

        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", gap: "32px", padding: "32px", paddingTop: "80px", position: "relative", zIndex: 10 }}>
          {/* Status badge: brown tick (successful), bobbing π coin (pending), red cross (failed) */}
          {isConfirmed ? (
            <div className="w-24 h-24 rounded-full flex items-center justify-center shadow-2xl"
              style={{ background: GRADIENT, boxShadow: "0 12px 40px rgba(89, 44, 22, 0.45)" }}>
              <CheckCircle className="w-12 h-12 text-white" strokeWidth={2.5} />
            </div>
          ) : isFailed ? (
            <div className="w-24 h-24 rounded-full flex items-center justify-center shadow-2xl"
              style={{ background: "linear-gradient(to right, #B91C1C, #EF4444)", boxShadow: "0 12px 40px rgba(185, 28, 28, 0.4)" }}>
              <XCircle className="w-12 h-12 text-white" strokeWidth={2.5} />
            </div>
          ) : (
            <div className="w-24 h-24 rounded-full flex items-center justify-center shadow-2xl"
              style={{ background: TERRACOTTA_GRADIENT, boxShadow: "0 12px 40px rgba(181, 90, 56, 0.4)", animation: "pay-bob 1.8s ease-in-out infinite" }}>
              <svg viewBox="0 0 24 24" width="44" height="44" fill="none" xmlns="http://www.w3.org/2000/svg">
                <text x="12" y="12" textAnchor="middle" dominantBaseline="central" fill="white" fontSize="22" fontWeight="bold" fontFamily="serif">π</text>
              </svg>
            </div>
          )}

          <div className="text-center">
            <p className="text-gray-900 dark:text-white font-bold text-2xl mb-1">
              {isConfirmed ? "Successful!" : isFailed ? "Failed!" : "Pending!"}
            </p>
            <p className="text-gray-400 text-sm text-center">
              {isConfirmed
                ? "Your transaction was done on the Pi Network blockchain & added to your ledger."
                : liveStatus === "expired"
                  ? "Your payment wasn't found on the Pi blockchain within 1 hour, so nothing was added to your ledger. If you sent it, use Automatic Transaction to add it."
                  : isFailed
                    ? "Your payment failed on the Pi blockchain, so no Pi was sent and nothing was added to your ledger. If you retry it in the Pi Wallet, this page updates by itself."
                    : "Your payment is being checked on the Pi blockchain. This page updates by itself."}
            </p>
          </div>

          {/* Receipt card */}
          <div
            className="w-full max-w-sm bg-white dark:bg-card border border-gray-100 dark:border-border shadow-xl"
            style={{ borderRadius: "24px", overflow: "hidden", animation: "pay-fade-up 0.5s 0.12s both" }}
          >
            <div className="flex flex-col items-center py-6 border-b border-gray-100 dark:border-border">
              <p className="text-[10px] uppercase tracking-widest text-gray-400 dark:text-muted-foreground mb-1">{isConfirmed ? "Amount Paid" : "Amount"}</p>
              <p
                className="font-black text-gray-900 dark:text-foreground leading-none"
                style={{ fontSize: "clamp(2.5rem, 12vw, 3.5rem)" }}
              >
                {amount} π
              </p>
            </div>

            <div className="px-5 py-4 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-gray-400 dark:text-muted-foreground text-sm">Paid To</span>
                <span className="text-gray-900 dark:text-foreground font-semibold text-sm">{paidRecipientName || recipientName || pioneerQuery || "Pioneer Contact"}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-gray-400 dark:text-muted-foreground text-sm">Status</span>
                {isConfirmed ? (
                  <span className="px-3 py-1 rounded-full bg-green-100 dark:bg-green-950/30 text-green-700 dark:text-green-400 text-xs font-medium flex items-center gap-1.5">
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-green-500 flex items-center justify-center flex-shrink-0">
                      <svg className="w-2 h-2" viewBox="0 0 12 12" fill="none">
                        <path d="M2 6l3 3 5-5" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    Successful
                  </span>
                ) : isFailed ? (
                  <span className="px-3 py-1 rounded-full bg-red-100 dark:bg-red-950/30 text-red-700 dark:text-red-400 text-xs font-medium flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-red-500 flex-shrink-0" strokeWidth={2.6} />
                    Failed
                  </span>
                ) : (
                  <span className="px-3 py-1 rounded-full bg-yellow-100 dark:bg-yellow-950/30 text-yellow-700 dark:text-yellow-400 text-xs font-medium flex items-center gap-1.5">
                    <div className="w-3.5 h-3.5 rounded-full flex items-center justify-center flex-shrink-0" style={{ border: "2px solid #facc15" }}>
                      <span className="font-black leading-none" style={{ fontSize: "8px", color: "#facc15" }}>!</span>
                    </div>
                    Pending
                  </span>
                )}
              </div>
            </div>
          </div>

          {isConfirmed && (
            <>
            {/* Open Ledger button below modal box — matching AutomaticTransactionScreen style */}
            <button
              onClick={() => {
                const targetName = paidRecipientName || recipientName || pioneerQuery || "Pioneer Contact";
                if (onNavigateToLedger) {
                  onNavigateToLedger(targetName);
                }
              }}
              className="w-full max-w-sm py-4 rounded-2xl font-bold text-white text-base flex items-center justify-center gap-2 cursor-pointer relative z-30"
              style={{
                background: "linear-gradient(to right, #592C16, #7B3D1E)",
                boxShadow: "0 6px 24px rgba(89, 44, 22, 0.4)",
              }}
            >
              Open Ledger
              <BookOpen className="w-5 h-5" />
            </button>
            </>
          )}

          {/* While the payment can still change: check now, reopen the Pi Wallet, or cancel it */}
          {canStillChange && (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", maxWidth: "24rem" }}>
              <button
                onClick={() => void checkForPayment("check", true)}
                disabled={isChecking}
                className="w-full py-4 rounded-2xl font-bold text-base text-white"
                style={{ background: GRADIENT, boxShadow: "0 6px 24px rgba(89, 44, 22, 0.4)", opacity: isChecking ? 0.7 : 1 }}
              >
                {isChecking ? "Checking…" : "Check"}
              </button>
              <button
                onClick={() => void reopenWallet()}
                className="w-full py-4 rounded-2xl border-2 border-gray-200 dark:border-border text-gray-700 dark:text-foreground font-bold text-base"
              >
                Reopen Pi Wallet
              </button>
              <button
                onClick={() => void cancelWaiting()}
                disabled={isCancelling}
                className="w-full py-3 text-gray-500 dark:text-muted-foreground text-sm"
                style={{ minHeight: "44px", fontWeight: 600, opacity: isCancelling ? 0.6 : 1 }}
              >
                {isCancelling ? "Cancelling…" : "Cancel payment"}
              </button>
            </div>
          )}

          {/* Bottom actions — pinned to bottom via marginTop auto */}
          {!canStillChange && (
          <div style={{ display: "flex", gap: "12px", width: "100%", maxWidth: "24rem", marginTop: "auto" }}>
            <button
              onClick={onBack}
              className="flex-1 py-4 rounded-2xl border-2 border-gray-200 dark:border-border text-gray-700 dark:text-foreground font-bold text-base flex items-center justify-center gap-2 hover:bg-gray-50 dark:hover:bg-secondary transition-colors"
            >
              <Home className="w-4 h-4" />
              Home
            </button>
            <button
              onClick={resetForm}
              className="flex-1 py-4 rounded-2xl font-bold text-base text-white flex items-center justify-center gap-2"
              style={{ background: GRADIENT, boxShadow: "0 6px 24px rgba(89, 44, 22, 0.4)" }}
            >
              Pay Again
            </button>
          </div>
          )}
        </div>

        <style>{`
          @keyframes pay-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-9px); } }
          @keyframes pay-pop { 0% { transform: scale(0); opacity: 0; } 60% { transform: scale(1.12); } 100% { transform: scale(1); opacity: 1; } }
          @keyframes pay-fade-up { 0% { transform: translateY(14px); opacity: 0; } 100% { transform: translateY(0); opacity: 1; } }
        `}</style>
      </div>
    );
  }

  // ── Payment Form (default) ─────────────────────────────────────────────
  return (
    <div className="bg-gradient-to-b from-white to-[#F5EDE6]/30 dark:from-[#0F1115] dark:to-[#0F1115]" style={{ height: "100dvh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <Header onBack={onBack} paymentsToNextFetch={paymentsToNextFetch} />

      {/* Form content: fits the viewport, no scrolling */}
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden", padding: "12px 16px 0" }}>
        {/* One card: Public Key, or, Pioneer, Amount and the preset amounts */}
        <div className="bg-white dark:bg-card rounded-2xl shadow-md dark:border dark:border-border px-4 pt-4 pb-3">
        {/* Public key */}
        <div>
          <label className="block text-base font-semibold text-gray-700 dark:text-foreground mb-2">
            Public Key
          </label>
          <div className="flex items-center bg-gray-50 dark:bg-secondary border-2 border-gray-100 dark:border-border focus-within:border-[#592C16] dark:focus-within:border-[#8A532B] rounded-2xl px-4 py-3.5 transition-all shadow-sm">
            <textarea
              value={!isPublicKeyFocused && publicKey.length > 10
                ? `${publicKey.slice(0, 5)}.....${publicKey.slice(-5)}`
                : publicKey}
              onChange={(e) => handlePublicKeyChange(e.target.value.replace(/[\r\n]/g, ""))}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
              onFocus={() => setIsPublicKeyFocused(true)}
              onBlur={() => setIsPublicKeyFocused(false)}
              placeholder="Pi Wallet Address"
              rows={isPublicKeyFocused && publicKey.length > 20 ? Math.min(4, Math.max(1, Math.ceil(publicKey.length / 20))) : 1}
              className="flex-1 min-w-0 bg-transparent text-gray-900 dark:text-foreground placeholder-gray-400 dark:placeholder-muted-foreground outline-none text-base font-medium px-3 resize-none break-all leading-snug overflow-hidden"
            />
            {/* Vertical divider — 2px wide, clearly visible */}
            <div className="w-0.5 h-7 bg-gray-300 dark:bg-border mx-3 flex-shrink-0 rounded-full" />
            {/* Verification tick */}
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 border-2 transition-all duration-300 ${isVerified
                ? "bg-[#592C16] border-[#592C16]"
                : "bg-white dark:bg-card border-gray-300 dark:border-border"
                }`}
            >
              <Check
                className={`w-4 h-4 transition-colors duration-300 ${isVerified ? "text-white" : "text-gray-300 dark:text-muted-foreground"
                  }`}
                strokeWidth={3}
              />
            </div>
          </div>

          {/* Not-in-contacts message — displayed directly below Public Key field box (above 'or' divider) */}
          {publicKey.trim() && !isVerified && (
            <div className="mt-3 px-4 py-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 rounded-2xl">
              <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed mb-3">
                The wallet address you entered is not saved in your Contact List. Kindly tap on the button given below to add it to your Contacts.
              </p>
              <button
                onClick={() => onAddPioneer?.(publicKey.trim())}
                className="w-full py-3 px-4 rounded-xl text-white font-semibold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2"
                style={{ background: "linear-gradient(to right, #592C16, #7B3D1E)", boxShadow: "0 4px 16px rgba(89, 44, 22, 0.35)" }}
              >
                <span>Add Contact</span>
                <UserPlus className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* or */}
        {/* Same visible gap on both sides of the "or" line: field box's bottom edge → line = 27px,
            line → top of the "Pioneer" letters = 27px (7px half-row + 17px + ~3px space above the capitals) */}
        <div style={{ marginTop: "20px", marginBottom: "17px" }} className="flex items-center gap-3 leading-none">
          <div className="flex-1 h-px bg-gray-100 dark:bg-border" />
          <span className="text-sm leading-none font-medium text-gray-400 dark:text-muted-foreground">or</span>
          <div className="flex-1 h-px bg-gray-100 dark:bg-border" />
        </div>

        {/* Pioneer — searchbar + dropdown */}
        <div className="relative z-50">
          <label className="block text-base leading-none font-semibold text-gray-700 dark:text-foreground mb-3">
            Pioneer
          </label>
          {/* Visually disabled when wallet is typed but not found in contacts */}
          {publicKey.trim() && !isVerified ? (
            <div className="flex items-center gap-3 bg-gray-200 dark:bg-secondary border-2 border-dashed border-gray-300 dark:border-border rounded-2xl px-4 py-3.5 cursor-not-allowed">
              <Lock className="w-4 h-4 text-gray-400 dark:text-muted-foreground flex-shrink-0" />
              <span className="flex-1 text-gray-400 dark:text-muted-foreground text-base line-through select-none">
                Select from Contacts
              </span>
            </div>
          ) : isVerified ? (
            // Picked contact: same chip as the Add Manual / Analytics contact search
            <div className="flex items-center justify-between px-4 py-3 bg-[#F5EDE6] dark:bg-[#8A532B]/20 border border-[#592C16]/20 dark:border-[#8A532B]/40 rounded-xl">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-full flex items-center justify-center text-[#592C16] text-xs font-bold flex-shrink-0" style={{ background: "linear-gradient(to right, #F3E2D2, #EFC8AC)" }}>
                  {getInitials(recipientName)}
                </div>
                <span className="text-gray-900 dark:text-foreground font-medium text-sm truncate">{recipientName}</span>
              </div>
              <button
                type="button"
                aria-label="Clear contact"
                onClick={() => { setPublicKey(""); setPioneerQuery(""); }}
                className="p-1 rounded-full hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors group flex-shrink-0"
              >
                <X className="w-4 h-4 text-gray-400 group-hover:text-red-500" />
              </button>
            </div>
          ) : (
            // Same search field + suggestion dropdown as the Add Manual / Analytics contact search
            <div className="relative">
              <input
                type="text"
                value={pioneerQuery}
                onFocus={() => setIsDropdownOpen(true)}
                onBlur={handlePioneerBlur}
                onChange={(e) => handlePioneerSearchChange(e.target.value)}
                placeholder="Select from Contacts"
                className="w-full pl-12 pr-4 py-3 bg-gray-50 dark:bg-secondary border border-gray-200 dark:border-border text-foreground placeholder:text-muted-foreground rounded-xl focus:outline-none focus:ring-2 focus:ring-[#592C16] dark:focus:ring-[#8A532B] focus:border-transparent caret-black dark:caret-white transition-all"
              />
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-muted-foreground pointer-events-none z-10" />
              {isDropdownOpen && pioneerQuery.trim().length > 0 && filteredContacts.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-card border border-gray-100 dark:border-border rounded-xl shadow-2xl max-h-44 overflow-y-auto z-[9999]">
                  {filteredContacts.map((contact) => (
                    <div
                      key={contact.id}
                      onMouseDown={(e) => { e.preventDefault(); handleSelectPioneer(contact); }}
                      className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#F5EDE6] dark:hover:bg-secondary cursor-pointer transition-colors border-b border-gray-50 dark:border-border last:border-none"
                    >
                      <div className="w-7 h-7 rounded-full flex items-center justify-center text-[#592C16] text-xs font-bold" style={{ background: "linear-gradient(to right, #F3E2D2, #EFC8AC)" }}>
                        {getInitials(contact.name)}
                      </div>
                      <span className="text-gray-900 dark:text-foreground text-sm font-medium">{contact.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Amount */}
        <div style={{ marginTop: "20px" }}>
          <label className="block text-base font-semibold text-gray-700 dark:text-foreground mb-3 text-center">
            Amount
          </label>

          {/* The number sits exactly in the centre: an invisible π on the left balances the π on the
              right, and the input is as wide as its text (sized by the hidden copy in the same grid cell). */}
          <div ref={amountRowRef} className="flex items-baseline justify-center w-full mb-4" style={{ fontSize: amountFitPx ? `min(clamp(2.5rem, 13vw, 4.25rem), ${amountFitPx}px)` : "clamp(2.5rem, 13vw, 4.25rem)" }}>
            <span
              aria-hidden="true"
              className="font-black mr-2 leading-none select-none invisible flex-shrink-0"
              style={{ fontSize: "0.82em" }}
            >
              π
            </span>
            <div
              className="grid min-w-0"
            >
              <span
                ref={amountTextRef}
                aria-hidden="true"
                className={`whitespace-pre font-black leading-none pointer-events-none select-none ${amount ? "invisible" : "text-gray-200 dark:text-gray-700"}`}
                style={{ gridArea: "1 / 1", fontVariantNumeric: "tabular-nums" }}
              >
                {amount || "0.0000001"}
              </span>
            <input
              type="number"
              value={amount}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "" || (Number(val) >= 0 && AMOUNT_INPUT_PATTERN.test(val))) setAmount(val);
              }}
              min="0"
              aria-label="Amount in Pi"
              className="bg-transparent text-center font-black text-black dark:text-foreground outline-none p-0 placeholder-gray-200 dark:placeholder-gray-700 [-moz-appearance:_textfield] [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none leading-none"
              style={{ gridArea: "1 / 1", width: 0, minWidth: "100%", fontSize: "inherit", fontVariantNumeric: "tabular-nums" }}
            />
            </div>
            <span
              ref={amountPiRef}
              className="font-black text-gray-300 dark:text-muted-foreground ml-2 leading-none select-none flex-shrink-0"
              style={{ fontSize: "0.82em" }}
            >
              π
            </span>
          </div>

          {/* Quick amount chips */}
          <div className="flex flex-nowrap justify-center" style={{ gap: "clamp(4px, calc(5vw - 12px), 6px)" }}>
            {AMOUNT_PRESETS.map((preset) => {
              const isSelected = amount === preset;
              return (
                <button
                  key={preset}
                  onClick={() => setAmount(preset)}
                  className={`py-1.5 rounded-full font-semibold whitespace-nowrap transition-all ${isSelected
                    ? "text-white shadow-md border-0"
                    : "bg-white dark:bg-card border border-gray-200 dark:border-border text-gray-600 dark:text-muted-foreground hover:border-[#592C16] dark:hover:border-[#8A532B] hover:text-[#592C16] dark:hover:text-[#EFC8AC]"
                    }`}
                  // Below 360px wide the chips shrink a little so 3.14 ... 1000 stay inside the card.
                  style={{ fontSize: "clamp(0.75rem, 3.9vw, 0.875rem)", paddingInline: "clamp(4px, calc(10vw - 26px), 10px)", ...(isSelected ? { background: GRADIENT } : {}) }}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>
        </div>
      </div>

      {/* "Paying to" card + Pay button: only once a pioneer is selected and a valid amount (> 0) is entered */}
      {hasAmount && isVerified && (
      <div className="flex-shrink-0 relative z-30">
        {/* Same white panel as the Fetching for + Fetch bar on Automatic Transaction */}
        <div
          style={{ paddingBottom: "32px", paddingTop: "12px", paddingLeft: "20px", paddingRight: "20px" }}
          className="bg-white/90 dark:bg-background/90 backdrop-blur-xl shadow-[0_-8px_32px_rgba(0,0,0,0.07)] dark:shadow-[0_-8px_32px_rgba(0,0,0,0.4)] rounded-t-3xl"
        >
          <div className="mb-4 bg-white dark:bg-card rounded-2xl shadow-md dark:border dark:border-border p-4 flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              {isVerified ? (
                <div className="w-11 h-11 rounded-full flex items-center justify-center text-[#592C16] text-base font-bold shadow-md flex-shrink-0" style={{ background: "linear-gradient(to right, #F3E2D2, #EFC8AC)" }}>
                  {getInitials(recipientName)}
                </div>
              ) : (
                <div className="w-11 h-11 rounded-full bg-gray-100 dark:bg-secondary flex items-center justify-center flex-shrink-0">
                  <Search className="w-5 h-5 text-gray-400 dark:text-muted-foreground" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs text-gray-500 dark:text-muted-foreground mb-0.5">Paying to</p>
                <p className="text-gray-900 dark:text-foreground font-semibold text-sm truncate">
                  {recipientName || "Select recipient"}
                </p>
              </div>
            </div>
            <div className="text-right flex-shrink-0 pl-3">
              <p className="text-xs text-gray-500 dark:text-muted-foreground mb-0.5">Amount</p>
              <p className={`font-black text-lg leading-none ${amount ? "text-[#592C16] dark:text-[#EFC8AC]" : "text-gray-300 dark:text-muted-foreground"}`}>
                {amount ? `${amount} π` : "— π"}
              </p>
            </div>
          </div>

          {!isDropdownOpen && (
          <button
            disabled={!canPay}
            onClick={() => void handlePay()}
            className="w-full py-4 rounded-2xl font-bold text-lg transition-all disabled:cursor-not-allowed"
            style={{
              background: !canPay ? (isDark ? "#252830" : "#e5e7eb") : GRADIENT,
              boxShadow: !canPay ? "none" : "0 6px 24px rgba(89, 44, 22, 0.45), 0 2px 8px rgba(138, 83, 43, 0.25)",
              color: !canPay ? (isDark ? "#9a9aa5" : "#9ca3af") : "#fff",
            }}
          >
            {isStarting ? "Starting…" : "Pay"}
          </button>
          )}
        </div>
      </div>
      )}

      {inviteName !== null && <InviteModal name={inviteName} onClose={() => setInviteName(null)} />}

      {payNotice && (
        <div
          className="fixed inset-0 backdrop-blur-sm flex items-center justify-center"
          style={{ zIndex: 400, background: "rgba(0,0,0,0.5)", padding: "0 24px" }}
        >
          <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }`}</style>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-describedby="pay-notice-text"
            style={{
              width: "100%",
              maxWidth: "360px",
              borderRadius: "16px",
              padding: "24px",
              background: isDark ? "#1A1D24" : "#ffffff",
              border: isDark ? "1px solid #2A2D35" : "none",
              animation: "modal-pop 0.22s cubic-bezier(0.34,1.56,0.64,1) both",
              boxShadow: "0 4px 24px rgba(0,0,0,0.12), 0 1px 4px rgba(0,0,0,0.08)",
            }}
          >
            <div id="pay-notice-text" className="text-sm" style={{ marginBottom: "20px", color: isDark ? "#D1D5DB" : "#374151", lineHeight: 1.6 }}>
              <p style={{ marginBottom: "12px" }}>
                As the Pi Core Team (PCT) hasn&rsquo;t yet permitted direct User 2 User (U2U) payments from within the third-party apps, you will be redirected out of this app to make the payment via Pi Wallet.
              </p>
              <p style={{ marginBottom: "12px" }}>
                Enter <strong>amount</strong> manually inside the Pi wallet to pay. After the payment is completed, press back button twice of the Pi Browser to come back to this app.
              </p>
              <img src={piWalletRefer} alt="Pi Wallet" style={{ display: "block", width: "100%", height: "auto", borderRadius: "8px", marginBottom: "12px" }} />
              <p style={{ marginBottom: "12px" }}>
                We will confirm your payment automatically while you can also tap on the &lsquo;Check&rsquo; button manually to confirm.
              </p>
              <p>
                You will be able to check the status of your payment in the &lsquo;History&rsquo; section of your Dashboard.
              </p>
            </div>
            {/* Do not show again: takes effect only when ticked and OK is tapped */}
            <label className="flex items-center justify-center gap-2.5 cursor-pointer select-none" style={{ marginBottom: "16px" }}>
              <input
                type="checkbox"
                checked={hidePayNoticeTicked}
                onChange={(e) => setHidePayNoticeTicked(e.target.checked)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={`w-5 h-5 rounded-md border-2 flex items-center justify-center flex-shrink-0 transition-colors ${hidePayNoticeTicked ? "border-[#B55A38] bg-[#B55A38]/10" : "border-gray-300 dark:border-border bg-white dark:bg-transparent"}`}
              >
                {hidePayNoticeTicked && <Check className="w-3.5 h-3.5 text-[#B55A38]" strokeWidth={3.5} />}
              </span>
              <span className="text-sm font-medium" style={{ color: isDark ? "#D1D5DB" : "#374151" }}>Do not show again</span>
            </label>
            <button
              type="button"
              autoFocus
              onClick={() => {
                if (hidePayNoticeTicked) {
                  try { localStorage.setItem(HIDE_PAY_NOTICE_KEY, "1"); } catch { /* storage blocked: just continue */ }
                }
                const n = payNotice; if (!n) return; setPayNotice(null); void continueToWallet(n.contact, n.intent, n.amountText);
              }}
              className="w-full text-white"
              style={{ minHeight: "48px", borderRadius: "9999px", fontWeight: 700, background: GRADIENT, boxShadow: "0 6px 24px rgba(89,44,22,0.35)", marginBottom: "12px" }}
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => {
                // Back to Payment Details: nothing is paid, so cancel the payment the server started.
                const n = payNotice; setPayNotice(null);
                if (n) void intents.cancel(n.intent.id).catch(() => { /* it expires on its own */ });
              }}
              className="w-full border-2 border-gray-200 dark:border-border bg-white dark:bg-transparent text-gray-700 dark:text-foreground hover:bg-gray-50 dark:hover:bg-secondary transition-colors"
              style={{ minHeight: "48px", borderRadius: "9999px", fontWeight: 700 }}
            >
              Back
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Shared header: "Payment Details" centred between two equal 36px slots ──────
function Header({ onBack, hideBack = false, paymentsToNextFetch }: { onBack: () => void; hideBack?: boolean; paymentsToNextFetch?: number }) {
  return (
    <header className="flex-shrink-0 bg-white dark:bg-card shadow-sm border-b border-gray-200 dark:border-border">
      <div className="px-6 py-4 flex items-center justify-between">
        <div className="w-9">
          {!hideBack && (
            <button
              onClick={onBack}
              className="w-9 h-9 rounded-full bg-gray-100 dark:bg-secondary hover:bg-gray-200 dark:hover:bg-secondary/80 flex items-center justify-center transition-colors"
            >
              <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-foreground" />
            </button>
          )}
        </div>
        <div className="text-center">
          <h1 className="font-bold text-gray-900 dark:text-foreground text-lg">Payment Details</h1>
          {paymentsToNextFetch !== undefined && (
            <p className="text-xs leading-tight mt-0.5 text-[#B55A38]">
              You're <span className="font-bold">{paymentsToNextFetch}</span> {paymentsToNextFetch === 1 ? "payment" : "payments"} away from <span className="font-bold">1</span> free fetch credit!
            </p>
          )}
        </div>
        <div className="w-9 flex-shrink-0" aria-hidden="true" />{/* same width as the back slot: keeps the title centred */}
      </div>
    </header>
  );
}

