import { useState, useEffect, useRef, type MutableRefObject, type RefObject } from "react";
import { Wallet, History } from "lucide-react";
import penFeatherIcon from "./assets/penfeathericon.png";
import bookLogo from "./assets/logo.svg";
import { Dashboard } from "./components/Dashboard";
import { localDateString } from "./components/CheckInCalendar";
import { AddCustomer } from "./components/AddCustomer";
import { CustomerLedger } from "./components/CustomerLedger";
import { ReportsAnalytics } from "./components/ReportsAnalytics";
import { Settings } from "./components/Settings";
import { AddEntry, hasManualEntryReturn } from "./components/AddEntry";
import { MerchantDashboard } from "./components/MerchantDashboard";
import { Toaster } from "./components/ui/sonner";
import { toast } from "sonner";
import { DarkModeProvider } from "./contexts/DarkModeContext";
import { PayScreen } from "./components/PayScreen";
import { ContactsScreen } from "./components/ContactsScreen";
import { ContactDetails } from "./components/ContactDetails";
import { AutomaticTransactionScreen } from "./components/AutomaticTransactionScreen";
import { QRScannerScreen } from "./components/QRScannerScreen";
import { PayMethodModal } from "./components/PayMethodModal";
import { PremiumModal } from "./components/PremiumModal";
import { BottomNav } from "./components/BottomNav";
import { PullToRefresh } from "./components/PullToRefresh";
import { Contact, Transaction, normalizeContactName, type CheckInResult } from "./types";
import { useBookkeeping, useLatestPayments, usePaymentHistory } from "./hooks/useBookkeeping";
import { useAutoSync, useRecentTransactions } from "./hooks/useAutoSync";
import { ApiError, auth, contactsApi, transactionsApi } from "./lib/api";
import { signInWithPi, type PiSession } from "./lib/piAuth";
import { checkPremiumStatus } from "./lib/piPayments";
import { loadPendingWalletPayment, clearPendingWalletPayment } from "./lib/piWalletPay";
import { isBrandNewAccount, loadOnboarding, saveOnboarding, type OnboardingMessage, type OnboardingProgress } from "./lib/onboarding";


type Screen =
  | "login" | "dashboard" | "addCustomer" | "customerLedger"
  | "merchantDashboard" | "analyze" | "settings" | "addEntry"
  | "pay" | "contacts" | "autoTransaction" | "qrPay" | "contactDetails";

// Shared keyframe + guest modal component
function GuestModal({ onConnect, onDismiss }: { onConnect: () => void; onDismiss: () => void }) {
  return (
    <div className="fixed inset-0 z-[300] backdrop-blur-sm bg-black/50 flex items-center justify-center px-6">
      <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }`}</style>
      <div className="relative w-full max-w-[360px]" style={{ animation: "modal-pop 0.22s cubic-bezier(0.34,1.56,0.64,1) both" }}>
        <div className="bg-white dark:bg-card rounded-2xl p-6 text-center" style={{ boxShadow: "0 4px 24px rgba(0,0,0,0.12), 0 1px 4px rgba(0,0,0,0.08)" }}>
          {/* Enlarged wallet icon with Pi icon from Pay button centered inside it */}
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 shadow-lg relative" style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}>
            <div className="relative flex items-center justify-center w-10 h-10">
              <Wallet className="w-9 h-9 text-white" />
              <div className="absolute inset-0 flex items-center justify-center" style={{ transform: "translate(-4.5px, 2.5px)" }}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <text x="12" y="12" textAnchor="middle" dominantBaseline="central" fill="white" fontSize="20" fontWeight="bold" fontFamily="serif">π</text>
                </svg>
              </div>
            </div>
          </div>
          <h3 className="font-bold text-gray-900 dark:text-foreground text-lg mb-2">Connect Pi Wallet</h3>
          <p className="text-sm text-gray-500 dark:text-muted-foreground mb-6 leading-relaxed">
            You need to connect your Pi Wallet to add or update information.
          </p>
          <button
            onClick={onConnect}
            className="w-full py-3 rounded-full text-white font-bold mb-4 shadow-lg hover:shadow-xl transition-shadow duration-300"
            style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
          >
            Connect Pi Wallet
          </button>
          <button
            onClick={onDismiss}
            className="w-full py-3 rounded-full font-semibold text-gray-500 dark:text-muted-foreground border border-gray-200 dark:border-border text-sm"
          >
            Continue as Guest
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Landing book logo, centred, sized so each edge sits halfway between the pill buttons' edge
 * (this box is as wide as the pills) and the B / G of the BOOKKEEPING title.
 */
function LoginBookLogo({ titleRef }: { titleRef: RefObject<HTMLHeadingElement | null> }) {
  const [titleWidth, setTitleWidth] = useState(0);
  // useEffect, not useLayoutEffect: the title is rendered after the logo, and its ref is only
  // attached after this component's layout effects run (it was null there, so the width stayed 0
  // and the logo showed at half the pill width).
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    // offsetWidth ignores the title's zoom animation (a transform), so this is its final width.
    const measure = () => setTitleWidth(el.offsetWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [titleRef]);
  return (
    <img
      src={bookLogo}
      alt="Bookkeeping Logo"
      style={{ width: `calc((100% + ${titleWidth}px) / 2)`, height: "auto" }}
      className="object-contain drop-shadow-md logo-title-container"
    />
  );
}

function LoginLogoTitle({ titleRef }: { titleRef: RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="logo-title-container" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
      <h1
        ref={titleRef}
        className="text-gray-900 dark:text-foreground text-center"
        style={{ fontFamily: "'Dancing Script', cursive", fontSize: "2.35rem", fontWeight: 700, lineHeight: 1.1 }}
      >
        BOOKKEEPING
      </h1>
    </div>
  );
}

function AppContent({ pullRefreshRef }: { pullRefreshRef: MutableRefObject<(() => Promise<void>) | null> }) {
  const bk = useBookkeeping();

  const [currentScreen, setCurrentScreen] = useState<Screen>("login");
  const [isGuest, setIsGuest] = useState(false);
  // Pi-verified session (uid + username from App Studio — never from the browser)
  const [piSession, setPiSession] = useState<PiSession | null>(null);
  // Username saved at sign-in; shown after a reload restores the session (no new Pi sign-in).
  const [restoredUsername, setRestoredUsername] = useState<string | null>(null);
  const userName = piSession?.user.username ?? restoredUsername ?? (isGuest ? "Guest User" : "");
  const [piBalance] = useState("0.00");
  const [piSignInLoading, setPiSignInLoading] = useState(false);
  const [piSignInError, setPiSignInError] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<string>("");
  const [selectedContactId, setSelectedContactId] = useState<string | undefined>(undefined);
  // Entry tapped in Home > Recent Transactions: the ledger scrolls to it and highlights it briefly.
  const [focusTransactionId, setFocusTransactionId] = useState<string | undefined>(undefined);
  const [selectedCategory, setSelectedCategory] = useState<"individual" | "business">("individual");
  // contacts comes from the bk hook when authenticated; otherwise stays empty
  const [localContacts, setLocalContacts] = useState<Contact[]>([]);
  const contacts = bk.isAuthenticated ? bk.contacts : localContacts;
  const [newContactId, setNewContactId] = useState<string | null>(null);
  const [selectedContactDetails, setSelectedContactDetails] = useState<Contact | null>(null);
  // Open Ledger was opened from Contact Details: its back arrow returns there (otherwise Home).
  const [ledgerFromContactDetails, setLedgerFromContactDetails] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [showPremiumModal, setShowPremiumModal] = useState(false);
  const [isPremium, setIsPremium] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [scannedWalletAddress, setScannedWalletAddress] = useState<string>("");
  // Address from Pay's "Add Contact" (not a saved contact yet): prefills AddCustomer, then
  // saving goes back to Pay with it. Empty when AddCustomer was opened from anywhere else.
  const [addContactWallet, setAddContactWallet] = useState<string>("");
  // Add Contact opened from Dashboard History ("Add to contact"): go back there when done, not to Pay.
  const [addContactFromHistory, setAddContactFromHistory] = useState(false);
  // Ripple/wiggle on the Contacts tab right after a contact was saved from History;
  // it keeps going until the user taps the Contacts tab (handleNavigate("contacts")).
  const [pulseContactsNav, setPulseContactsNav] = useState(false);
  const [pendingNewTransactions, setPendingNewTransactions] = useState<Record<string, Transaction[]>>({});

  // First-steps guide for brand-new accounts (see lib/onboarding.ts).
  const onboardingUserId = bk.user?.id;
  const [onboarding, setOnboarding] = useState<OnboardingProgress>(() => loadOnboarding(onboardingUserId));
  useEffect(() => {
    setOnboarding(loadOnboarding(onboardingUserId));
  }, [onboardingUserId]);
  const updateOnboarding = (patch: Partial<OnboardingProgress>) => {
    setOnboarding((prev) => {
      const next = { ...prev, ...patch };
      saveOnboarding(onboardingUserId, next);
      return next;
    });
  };
  const onboardingActive = !isGuest && bk.isAuthenticated && isBrandNewAccount(bk.user?.createdAt);
  const hasWalletAddress = !!bk.user?.walletPublicKey;
  const hasContact = bk.contacts.length > 0;
  // Saved entries and in-app payments both show up in a contact's totals.
  const hasTransaction = bk.contacts.some((c) => c.totalCredit > 0 || c.totalDebit > 0);
  // Each message stays (bell dot) until its step is done: address saved, first contact, first entry/payment.
  const onboardingMessage: OnboardingMessage = !onboardingActive
    ? null
    : !hasWalletAddress
      ? "wallet"
      : !hasContact
        ? "contact"
        : !hasTransaction
          ? "transaction"
          : null;
  // The bell ripples only until it is opened for the current message.
  const onboardingBellOpened =
    onboardingMessage === "wallet" ? onboarding.walletBellOpened
      : onboardingMessage === "contact" ? onboarding.contactSeen
        : onboardingMessage === "transaction" ? onboarding.transactionSeen
          : false;
  const pulseSettingsNav = onboardingMessage === "wallet" && onboarding.walletBellOpened;
  const pulseHomeNav = onboardingMessage === "transaction"
    ? !onboarding.homeTappedAfterContact
    : onboardingActive && hasWalletAddress && !onboarding.homeTapped;
  // Stays until the first contact is saved (onboardingMessage moves on), not just until Add Contact is tapped.
  const pulseAddContact = onboardingMessage === "contact" && onboarding.contactSeen;
  const pulseAddTransaction = onboardingMessage === "transaction" && onboarding.transactionSeen;
  // Daily check-in (calendar beside the bell): the month's calendar is loaded on open, when the app
  // comes back to the front and on a new day; the check-in itself happens only when the user taps
  // today in the calendar. A milestone reached shows the celebration.
  const [checkIn, setCheckIn] = useState<CheckInResult | null>(null);
  const [checkInReward, setCheckInReward] = useState<CheckInResult | null>(null);
  const lastCheckInKey = useRef<string | null>(null);
  useEffect(() => {
    const userId = bk.user?.id;
    if (!bk.sessionReady || !bk.isAuthenticated || isGuest || !userId) return;
    const run = () => {
      const today = localDateString();
      const runKey = `${userId}|${today}`;
      if (lastCheckInKey.current === runKey) return;
      lastCheckInKey.current = runKey;
      bk.getCheckIn(today)
        .then((res) => setCheckIn(res))
        .catch((err) => {
          console.error("Loading the check-in calendar failed", err);
          lastCheckInKey.current = null;
        });
    };
    run();
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(run, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bk.sessionReady, bk.isAuthenticated, isGuest, bk.user?.id]);
  useEffect(() => {
    if (!bk.isAuthenticated) { setCheckIn(null); setCheckInReward(null); }
  }, [bk.isAuthenticated]);
  /** The user tapped today in the calendar: record the check-in. Resolves false when it failed. */
  const handleCheckInToday = async (): Promise<boolean> => {
    try {
      const res = await bk.checkIn(localDateString());
      setCheckIn(res);
      if (res.earnedNow > 0) setCheckInReward(res);
      return true;
    } catch (err) {
      console.error("Daily check-in failed", err);
      toast.error("Couldn't check in. Please try again.");
      return false;
    }
  };

  // Bell's wallet message tapped: Settings opens straight on Profile with the wallet editor open.
  const [openWalletSettings, setOpenWalletSettings] = useState(false);

  // Query premium status on mount and when auth changes
  useEffect(() => {
    checkPremiumStatus()
      .then((status) => {
        if (status.isPremium) {
          setIsPremium(true);
        }
      })
      .catch(() => {});
  }, [bk.isAuthenticated]);

  // Resume a Pi Wallet payment that was still being waited for when the app reloaded (leaving
  // the app for the Pi Wallet can reload it): reopen Pay, which restores its waiting screen.
  // Deferred so it runs after the session-restore effect's own navigation to the dashboard.
  const pendingPayResumed = useRef(false);
  useEffect(() => {
    if (pendingPayResumed.current || !bk.sessionReady || !bk.user) return;
    pendingPayResumed.current = true;
    if (!loadPendingWalletPayment()) {
      // Left Manual Transaction for "View Pi Transactions": reopen it (AddEntry restores the form).
      if (hasManualEntryReturn()) window.setTimeout(() => setCurrentScreen("addEntry"), 0);
      return;
    }
    window.setTimeout(() => { setShowPayModal(false); setCurrentScreen("pay"); }, 0);
  }, [bk.sessionReady, bk.user]);

  /**
   * Pi Network sign-in:
   *   1. Pi.init({ version: "2.0" })
   *   2. Pi.authenticate(PI_SCOPES = ["username", "payments", "wallet_address"], onIncompletePaymentFound)
   *   3. POST accessToken → backend (/api/auth/pi) verifies it with Pi → session + uid + username
   *   4. Use the backend-verified uid/username as the user's identity (never the browser-supplied values)
   */
  const handlePiSignIn = async () => {
    setPiSignInLoading(true);
    setPiSignInError(null);
    try {
      const session = await signInWithPi();
      setPiSession(session);
      auth.setUsername(session.user.username);
      // The backend already verified the Pi token and opened this session (POST /api/auth/pi).
      try {
        await bk.startSession(session.sessionToken, session.backendUser);
      } catch {
        // Loading the data failed; the session is saved and the data loads on the next refresh.
      }
      setIsGuest(false);
      setCurrentScreen("dashboard");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Pi sign-in failed";
      setPiSignInError(msg);
    } finally {
      setPiSignInLoading(false);
    }
  };

  // Session restore: once the stored token is checked, a signed-in user goes straight to the dashboard.
  useEffect(() => {
    if (!bk.sessionReady || !bk.user) return;
    const savedUsername = auth.getUsername();
    setRestoredUsername(savedUsername);
    setIsGuest(false);
    setCurrentScreen((s) => (s === "login" ? "dashboard" : s));
    // The backend doesn't store the Pi username, so a session saved without it (signed in
    // before the username was kept, or storage cleared) would show no name. Ask Pi again
    // in the background: after the first consent Pi.authenticate is silent in the Pi Browser.
    if (!savedUsername) {
      const restoredUid = bk.user.piWalletAddress;
      void Promise.race([
        signInWithPi(),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("timeout")), 15000)),
      ])
        .then((session) => {
          // Pi is signed in to a different account than the saved session: don't switch
          // silently. Sign out and show the sign-in screen so the user chooses to continue.
          if (session.user.uid !== restoredUid) {
            handleLogout();
            toast("You're signed in to a different Pi account. Sign in again to continue.");
            return;
          }
          setPiSession(session);
          auth.setUsername(session.user.username);
          setRestoredUsername(session.user.username);
        })
        .catch(() => { /* keep the restored session; the name shows after the next sign-in */ });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bk.sessionReady]);

  const handleGuestLogin = () => {
    setIsGuest(true);
    setLocalContacts([]);
    setCurrentScreen("dashboard");
  };

  const handleNavigateToAddCustomer = (category: "individual" | "business", walletAddress = "") => {
    if (isGuest) { setShowGuestModal(true); return; }
    setAddContactFromHistory(false);
    setAddContactWallet(walletAddress);
    setSelectedCategory(category);
    setCurrentScreen("addCustomer");
  };

  // Background Pi payment sync (sent = debit, received = credit); see hooks/useAutoSync.ts.
  useAutoSync({
    enabled: bk.isAuthenticated && !isGuest,
    userId: bk.user?.id,
    userWalletAddress: bk.user?.walletPublicKey,
    contacts: bk.contacts,
    importScannedTransactions: bk.importScannedTransactions,
    onImported: (contact, saved) => {
      // Highlighted as "New" the next time that ledger is opened.
      setPendingNewTransactions((prev) => {
        const existing = prev[contact.name] || [];
        const ids = new Set(existing.map((t) => t.id));
        return { ...prev, [contact.name]: [...saved.filter((t) => !ids.has(t.id)).map((t) => ({ ...t, isNew: true })), ...existing] };
      });
    },
  });
  // Dashboard history: newest saved entries, reloaded whenever the summary changes (add/import/sync).
  const recentTransactions = useRecentTransactions(bk.isAuthenticated && !isGuest, bk.summary, 100);
  // Dashboard History tab: confirmed in-app payments only, loaded while that screen is open and
  // reloaded when contacts change (a contact added from History then shows its name).
  const paymentHistory = usePaymentHistory(
    currentScreen === "merchantDashboard" && bk.isAuthenticated && !isGuest,
    bk.contacts
  );
  // Pull-to-refresh: bumped on every pull so screens that load their own data reload it too.
  const [refreshNonce, setRefreshNonce] = useState(0);
  // Home bell: newest in-app payments, polled every 15 s while Home is open (and on a pull).
  const latestPayments = useLatestPayments(currentScreen === "dashboard" && bk.isAuthenticated && !isGuest, 15000, 5, refreshNonce);
  // Pull down on any signed-in screen: reload contacts and totals (which also reloads Home's
  // recent transactions and History), then the screens' own data. On the landing page it reloads the page; off for guests.
  pullRefreshRef.current =
    bk.isAuthenticated && !isGuest && currentScreen !== "login"
      ? async () => {
          setRefreshNonce((n) => n + 1);
          await Promise.all([bk.refreshAll(), bk.refreshUser()]);
        }
      : currentScreen === "login"
        ? async () => {
            // Landing page: nothing to reload but the page itself (also reloads the Pi SDK).
            window.location.reload();
          }
        : null;
  // Automatic screen: reload the user so "fetches left" includes packs bought since sign-in.
  // Pay screen: reload it so "payments away to earn 1 free fetch" counts payments confirmed since.
  const { refreshUser } = bk;
  useEffect(() => {
    if ((currentScreen === "autoTransaction" || currentScreen === "pay") && bk.isAuthenticated && !isGuest) void refreshUser();
  }, [currentScreen, bk.isAuthenticated, isGuest, refreshUser]);
  // Landing page: the BOOKKEEPING title, measured to size the book logo above it.
  const loginTitleRef = useRef<HTMLHeadingElement>(null);
  // Landing buttons: "Connect via Pi" is drawn bigger so it is exactly as wide as "Continue as Guest"
  // (same start and end). Measured on the page and corrected until the widths match.
  const guestButtonRef = useRef<HTMLButtonElement>(null);
  const piLabelRef = useRef<HTMLSpanElement>(null);
  const [piLabelScale, setPiLabelScale] = useState(1);
  useEffect(() => {
    if (currentScreen !== "login") return;
    const textWidth = (el: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().width;
    };
    const measure = () => {
      const guest = guestButtonRef.current;
      const pi = piLabelRef.current;
      if (!guest || !pi) return;
      const ratio = textWidth(guest) / textWidth(pi);
      if (Number.isFinite(ratio) && ratio > 0 && Math.abs(ratio - 1) > 0.002) setPiLabelScale((sc) => sc * ratio);
    };
    measure();
    void document.fonts?.ready.then(measure);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [currentScreen, piLabelScale, piSignInLoading]);

  const handleNavigateToCustomerLedger = (customerName: string, contactId?: string, newTransactions?: Transaction[]) => {
    setSelectedCustomer(customerName);
    setFocusTransactionId(undefined);
    setLedgerFromContactDetails(false);
    // Callers that pass only a name (Pay, Dashboard): find the contact so the ledger loads from the server.
    setSelectedContactId(contactId ?? contacts.find((c) => normalizeContactName(c.name) === normalizeContactName(customerName))?.id);
    if (newTransactions && newTransactions.length > 0) {
      setPendingNewTransactions((prev) => {
        const existing = prev[customerName] || [];
        const existingIds = new Set(existing.map((t) => t.id));
        const deduplicated = newTransactions.filter((t) => !existingIds.has(t.id));
        return {
          ...prev,
          [customerName]: [...deduplicated, ...existing],
        };
      });
    }
    setCurrentScreen("customerLedger");
  };

  // Pay: the server confirmed the payment on the blockchain and saved the ledger rows; reload the totals.
  // The saved ledger row is also marked "New", so the contact's ledger highlights it when opened
  // (from the Done screen's Open Ledger or from Contacts, also after the Pi Browser reloaded the app).
  const handlePaymentConfirmed = async (customerName?: string, contactId?: string, intent?: { txHash?: string | null }) => {
    await Promise.all([
      bk.refreshContacts(),
      bk.refreshSummary(),
      bk.refreshUser(), // "payments away to earn 1 free fetch" and the fetch limit changed

      (async () => {
        if (!customerName || !contactId) return;
        try {
          const rows = (await transactionsApi.ledger(contactId, 1, 20)).data;
          const hash = intent?.txHash?.toLowerCase();
          // The intent's tx hash when given; else the newest in-app payment row (just written by the server).
          const saved = (hash ? rows.find((t) => t.txHash?.toLowerCase() === hash) : undefined)
            ?? rows.find((t) => t.chainPaymentId && t.type === "debit" && /^Paid via (app|dApp) to /.test(t.description));
          if (!saved) return;
          setPendingNewTransactions((prev) => {
            const existing = prev[customerName] || [];
            if (existing.some((t) => t.id === saved.id)) return prev;
            return { ...prev, [customerName]: [{ ...saved, isNew: true }, ...existing] };
          });
        } catch {
          // The ledger still shows the payment, just without the "New" highlight.
        }
      })(),
    ]);
  };

  const handleBackToDashboard = () => {
    setCurrentScreen("dashboard");
  };

  const handleNavigateToAddEntry = () => {
    if (isGuest) { setShowGuestModal(true); return; }
    setCurrentScreen("addEntry");
  };

  const handleNavigateToAutoEntry = () => {
    if (isGuest) { setShowGuestModal(true); return; }
    setCurrentScreen("autoTransaction");
  };

  /** Saves a new contact. Returns true when saved; AddCustomer then shows its success screen. */
  const handleSaveCustomer = async (customer: { name: string; piWallet: string; category: "individual" | "business" }, boldOwnerName = false): Promise<boolean> => {
    // "Already assigned to <name>": the name is bold + italic only on the Add Contact screen.
    const assignedTo = (name: string) => boldOwnerName
      ? <span>The wallet address you entered is already assigned to <strong style={{ fontWeight: 700, fontStyle: "italic" }}>{name}</strong></span>
      : `The wallet address you entered is already assigned to ${name}`;
    const sameWallet = (list: Contact[]) => {
      const key = customer.piWallet.trim().toLowerCase();
      return list.find((c) => (c.piWalletAddress ?? "").trim().toLowerCase() === key);
    };
    if (bk.isAuthenticated) {
      try {
        const newContact = await bk.addContact({
          name: customer.name,
          piWalletAddress: customer.piWallet,
          category: customer.category,
        });
        setNewContactId(newContact.id);
        setSelectedContactDetails(newContact);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.code === "CONTACT_NAME_TAKEN") {
          toast.error(`The name "${customer.name}" is already taken. You must enter another name.`);
          return false;
        }
        if (err instanceof ApiError && err.status === 409) {
          // DUPLICATE_CONTACT: this wallet address already belongs to one of the user's contacts.
          let owner = sameWallet(contacts);
          if (!owner) {
            try { owner = sameWallet((await contactsApi.list()).data); } catch { /* use the generic text */ }
          }
          toast.error(owner
            ? assignedTo(owner.name)
            : "The wallet address you entered is already assigned to another contact");
          return false;
        }
        // Fall through to local state creation if API fails
      }
    }
    const localOwner = sameWallet(localContacts);
    if (localOwner) {
      toast.error(assignedTo(localOwner.name));
      return false;
    }
    // Fallback: create contact in local state (guest mode or offline)
    const newContact: Contact = {
      id: Date.now().toString(),
      name: customer.name,
      category: customer.category,
      piWalletAddress: customer.piWallet,
      txHash: "0x" + Math.random().toString(16).slice(2, 42),
      lastSeen: new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }),
      totalCredit: 0,
      totalDebit: 0,
    };
    setLocalContacts((prev) => [...prev, newContact]);
    setNewContactId(newContact.id);
    setSelectedContactDetails(newContact);
    return true;
  };

  const handleNavigate = (screen: string) => {
    if (screen === "pay") {
      setShowPayModal(true);
      return;
    }
    if (screen === "premium") {
      return;
    }
    if (screen === "contacts") setPulseContactsNav(false);
    if (screen === "home" && pulseHomeNav) {
      updateOnboarding(onboardingMessage === "transaction" ? { homeTapped: true, homeTappedAfterContact: true } : { homeTapped: true });
    }
    setShowPayModal(false);
    const validScreens: Screen[] = [
      "home", "dashboard", "addCustomer", "customerLedger",
      "merchantDashboard", "analyze", "settings", "addEntry",
      "pay", "contacts", "autoTransaction", "qrPay", "contactDetails",
    ];
    const mapped = screen === "home" ? "dashboard" : screen;
    if (validScreens.includes(mapped as Screen)) {
      if (mapped === "addCustomer") setAddContactWallet(""); // only Pay's "Add Contact" prefills it
      setCurrentScreen(mapped as Screen);
    }
  };

  const handleLogout = () => {
    clearPendingWalletPayment(); // a payment being waited for belongs to this account
    pendingPayResumed.current = false;
    bk.logout();
    setPiSession(null);
    setRestoredUsername(null);
    setIsGuest(false);
    setLocalContacts([]);
    setCurrentScreen("login");
  };

  /** Pay via QR: a wallet address was scanned. Open Pay with it prefilled (saved contact or not). */
  const handleQRScanned = (walletAddress: string) => {
    setScannedWalletAddress(walletAddress);
    setCurrentScreen("pay");
  };

  // When guest taps Pay via Contacts or Pay via QR — show guest guard instead
  const handlePayViaContacts = () => {
    setShowPayModal(false);
    if (isGuest) { setShowGuestModal(true); return; }
    setCurrentScreen("pay");
  };

  const handlePayViaQR = () => {
    setShowPayModal(false);
    if (isGuest) { setShowGuestModal(true); return; }
    setCurrentScreen("qrPay");
  };

  const totalDebit = bk.isAuthenticated && bk.summary
    ? bk.summary.totalDebit
    : contacts.reduce((sum, c) => sum + (c.totalDebit || 0), 0);
  const totalCredit = bk.isAuthenticated && bk.summary
    ? bk.summary.totalCredit
    : contacts.reduce((sum, c) => sum + (c.totalCredit || 0), 0);

  const navScreens: Screen[] = ["dashboard", "contacts", "merchantDashboard", "analyze", "settings"];
  const activeTab = ((): "home" | "contacts" | "pay" | "merchantDashboard" | "settings" => {
    if (currentScreen === "dashboard") return "home";
    if (currentScreen === "contacts") return "contacts";
    if (currentScreen === "merchantDashboard") return "merchantDashboard";
    if (currentScreen === "analyze") return "merchantDashboard";
    return "settings";
  })();
  const showNav = navScreens.includes(currentScreen);

  // Shared overlays (pay modal + guest modal + premium modal) rendered on top of any nav screen.
  // A plain element, not a component defined here: a component would be a new type on every
  // App render, so React would remount the pop-ups and replay their open animation (flicker).
  const sharedOverlays = (
    <>
      {showPayModal && (
        <PayMethodModal
          onPayViaContacts={handlePayViaContacts}
          onPayViaQR={handlePayViaQR}
          onClose={() => setShowPayModal(false)}
        />
      )}
      {showGuestModal && (
        <GuestModal
          onConnect={() => { setShowGuestModal(false); setCurrentScreen("login"); }}
          onDismiss={() => setShowGuestModal(false)}
        />
      )}
      {showPremiumModal && (
        <PremiumModal
          isOpen={showPremiumModal}
          onClose={() => setShowPremiumModal(false)}
          onSuccess={() => setIsPremium(true)}
          isAlreadyPremium={isPremium}
        />
      )}
    </>
  );

  // ── Screens ────────────────────────────────────────────────────────

  if (currentScreen === "autoTransaction") {
    return (
      <>
        <AutomaticTransactionScreen
          contacts={contacts}
          onBack={handleBackToDashboard}
          userWalletAddress={bk.user?.walletPublicKey ?? ""}
          onOpenSettings={() => handleNavigate("settings")}
          onSaveScanned={async (contactId, scanned) => {
            if (!bk.isAuthenticated) throw new Error("Please sign in with Pi to save these entries to your ledger.");
            const saved = await bk.importScannedTransactions(
              contactId,
              scanned
                .filter((tx) => tx.chainPaymentId && tx.chainTimestamp)
                .map((tx) => ({
                  chainPaymentId: tx.chainPaymentId as string,
                  description: tx.description,
                  amount: tx.amount,
                  type: tx.type,
                  timestamp: tx.chainTimestamp as string,
                  txHash: tx.chainTxHash,
                })),
              true
            );
            // A fetch counts only when it added at least one entry. A failed count doesn't undo the save.
            if (saved.added > 0) await bk.countAutomaticFetch().catch(() => {});
            return saved;
          }}
          fetchesLeft={bk.user ? Math.max(0, (bk.user.automaticFetchLimit ?? 5) - (bk.user.automaticFetches ?? 0)) : undefined}
          fetchLimit={bk.user?.automaticFetchLimit ?? 5}
          loadFetchPacks={bk.isAuthenticated && !isGuest ? bk.loadFetchPacks : undefined}
          buyFetchPack={bk.isAuthenticated && !isGuest ? bk.buyFetchPack : undefined}
          refundFetchPurchase={bk.isAuthenticated && !isGuest ? bk.refundFetchPurchase : undefined}
          onNavigateToLedger={(customerName, contactId, newTransactions) => {
            handleNavigateToCustomerLedger(customerName, contactId, newTransactions);
          }}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "qrPay") {
    return (
      <>
        <QRScannerScreen
          onBack={handleBackToDashboard}
          onScanned={handleQRScanned}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "addEntry") {
    return (
      <>
        <AddEntry
          onBack={handleBackToDashboard}
          userWalletAddress={bk.user?.walletPublicKey ?? ""}
          onOpenSettings={!isGuest && bk.isAuthenticated ? () => handleNavigate("settings") : undefined}
          onSave={async (newTransaction, contactId, timestamp) => {
            if (!bk.isAuthenticated) return newTransaction;
            try {
              // Show the saved row (server id), so the ledger doesn't list it twice.
              const saved = await bk.addTransaction({
                description: newTransaction.description,
                amount: newTransaction.amount,
                type: newTransaction.type,
                contactId,
                timestamp,
                txHash: newTransaction.txHash ?? undefined,
              });
              return { ...saved, isNew: true };
            } catch (e) {
              // Same hash already in the ledger: stay on the form, no local copy.
              if (e instanceof ApiError && e.code === "TX_ALREADY_RECORDED") {
                toast.error(
                  e.contactName
                    ? `This transaction is already recorded with ${e.contactName} in your ledger.`
                    : "This transaction is already recorded in your ledger."
                );
                return null;
              }
              console.error("Failed to save entry to database:", e);
              toast.error("Couldn't save the entry to your ledger. Please try again.");
              return newTransaction;
            }
          }}
          onSuccess={(contactName, newTransaction, contactId) => {
            handleNavigateToCustomerLedger(
              contactName,
              bk.isAuthenticated ? contactId : undefined,
              newTransaction ? [newTransaction] : undefined
            );
          }}
          contacts={contacts}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "pay") {
    return (
      <>
        <PayScreen
          onBack={handleBackToDashboard}
          contacts={contacts}
          prefilledAddress={scannedWalletAddress}
          onAddressUsed={() => setScannedWalletAddress("")}
          onAddPioneer={(walletAddress) => { handleNavigateToAddCustomer("individual", walletAddress); }}
          onNavigateToLedger={handleNavigateToCustomerLedger}
          onPaymentConfirmed={handlePaymentConfirmed}
          userWalletAddress={bk.user?.walletPublicKey ?? ""}
          onOpenSettings={() => handleNavigate("settings")}
          paymentsToNextFetch={bk.user && !isGuest ? bk.user.paymentsToNextFetch : undefined}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "contactDetails" && selectedContactDetails) {
    return (
      <>
        <ContactDetails
          contact={selectedContactDetails}
          canEditWallet={!bk.isAuthenticated}
          onBack={() => setCurrentScreen("contacts")}
          onUpdate={async (updated) => {
            if (contacts.some((c) => c.id !== updated.id && normalizeContactName(c.name) === normalizeContactName(updated.name))) {
              toast.error(`The name "${updated.name}" is already taken. You must enter another name.`);
              return false;
            }
            if (bk.isAuthenticated) {
              try {
                await bk.updateContact(updated.id, { name: updated.name });
              } catch (err) {
                toast.error(err instanceof ApiError && err.code === "CONTACT_NAME_TAKEN"
                  ? `The name "${updated.name}" is already taken. You must enter another name.`
                  : err instanceof Error ? err.message : "Couldn't save the name. Please try again.");
                return false;
              }
            }
            setLocalContacts((prev) => prev.map((c) => c.id === updated.id ? updated : c));
            setSelectedContactDetails(updated);
            return true;
          }}
          onNavigateToLedger={(customerName, contactId) => {
            handleNavigateToCustomerLedger(customerName, contactId);
            setLedgerFromContactDetails(true);
          }}
          onDelete={(contactId) => {
            setLocalContacts((prev) => prev.filter((c) => c.id !== contactId));
            if (bk.isAuthenticated) void bk.refreshContacts();
            setCurrentScreen("contacts");
          }}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "contacts") {
    return (
      <>
        <ContactsScreen
          contacts={contacts}
          onUpdateContacts={setLocalContacts}
          onNavigateToCustomerLedger={handleNavigateToCustomerLedger}
          onNavigateToContactDetails={(contact) => {
            setSelectedContactDetails(contact);
            setCurrentScreen("contactDetails");
          }}
          onNavigate={handleNavigate}
          newContactId={newContactId}
          onNewContactSeen={() => setNewContactId(null)}
          isGuest={isGuest}
        />
        {showNav && <BottomNav activeTab={activeTab} onNavigate={handleNavigate} pulseContacts={pulseContactsNav} pulseHome={pulseHomeNav} pulseSettings={pulseSettingsNav} pulsePay={pulseAddTransaction} />}
        {sharedOverlays}
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "settings") {
    return (
      <>
        <Settings
          userName={userName}
          piWalletAddress={bk.user?.walletPublicKey ?? ""}
          walletAddressSaves={bk.user?.walletAddressSaves ?? 0}
          openWalletEditor={openWalletSettings}
          onWalletEditorOpened={() => setOpenWalletSettings(false)}
          autoShowWalletInfo={onboardingMessage === "wallet" && !onboarding.walletInfoShown}
          onWalletInfoAutoShown={() => updateOnboarding({ walletInfoShown: true })}
          onSaveWalletAddress={async (address, confirmReset) => {
            if (!bk.isAuthenticated) throw new Error("Please sign in with Pi to save your wallet address.");
            await bk.updateWalletPublicKey(address, confirmReset);
          }}
          savedDisplayName={bk.user?.displayName}
          onSaveDisplayName={async (name) => {
            if (!bk.isAuthenticated) throw new Error("Please sign in with Pi to save your Display Name.");
            await bk.updateDisplayName(name);
          }}
          onBack={handleBackToDashboard}
          onNavigate={handleNavigate}
          onLogout={handleLogout}
          isGuest={isGuest}
          onTriggerGuestModal={() => setShowGuestModal(true)}
          isPremium={isPremium}
          onOpenPremiumModal={() => setShowPremiumModal(true)}
        />
        {showNav && <BottomNav activeTab={activeTab} onNavigate={handleNavigate} pulseContacts={pulseContactsNav} pulseHome={pulseHomeNav} pulseSettings={pulseSettingsNav} pulsePay={pulseAddTransaction} />}
        {sharedOverlays}
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "analyze") {
    return (
      <>
        <ReportsAnalytics onNavigate={handleNavigate} isGuest={isGuest} contacts={contacts} refreshKey={refreshNonce} />
        {showNav && <BottomNav activeTab={activeTab} onNavigate={handleNavigate} pulseContacts={pulseContactsNav} pulseHome={pulseHomeNav} pulseSettings={pulseSettingsNav} pulsePay={pulseAddTransaction} />}
        {sharedOverlays}
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "customerLedger") {
    return (
      <>
        <CustomerLedger
          key={`${selectedCustomer}-${selectedContactId}-${(pendingNewTransactions[selectedCustomer] || []).map(t => t.id).join('-')}`}
          customerName={selectedCustomer}
          contactId={selectedContactId}
          initialNewTransactions={pendingNewTransactions[selectedCustomer]}
          focusTransactionId={focusTransactionId}
          refreshKey={refreshNonce}
          contactWalletAddress={contacts.find((c) => c.id === selectedContactId)?.piWalletAddress ?? ""}
          onAddEntry={bk.isAuthenticated ? (entry) => bk.addTransaction(entry) : undefined}
          onUpdateNote={bk.isAuthenticated ? bk.updateTransactionNote : undefined}
          onBack={() => {
            // "New" highlights are shown once: clear them when leaving this ledger.
            setPendingNewTransactions((prev) => {
              if (!prev[selectedCustomer]) return prev;
              const next = { ...prev };
              delete next[selectedCustomer];
              return next;
            });
            if (ledgerFromContactDetails && selectedContactDetails) {
              setLedgerFromContactDetails(false);
              setCurrentScreen("contactDetails");
              return;
            }
            handleBackToDashboard();
          }}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "addCustomer") {
    return (
      <>
        <AddCustomer
          onBack={() => {
            setAddContactWallet("");
            if (addContactFromHistory) { setAddContactFromHistory(false); setCurrentScreen("merchantDashboard"); return; }
            handleBackToDashboard();
          }}
          onSave={(customer) => handleSaveCustomer(customer, true)}
          onDone={() => {
            if (addContactFromHistory) {
              // Came from Dashboard History: back there, where the payment now shows the name.
              setAddContactFromHistory(false);
              setAddContactWallet("");
              setCurrentScreen("merchantDashboard");
              setPulseContactsNav(true);
            } else if (addContactWallet) {
              // Came from Pay: go back to it with the new contact's address, so Pay is enabled.
              setScannedWalletAddress(addContactWallet);
              setAddContactWallet("");
              setCurrentScreen("pay");
            } else {
              setCurrentScreen("contacts");
            }
          }}
          defaultCategory={selectedCategory}
          defaultWallet={addContactWallet}
          doneLabel={addContactFromHistory ? "Back to History" : addContactWallet ? "Continue to Pay" : undefined}
          doneIcon={addContactFromHistory ? History : undefined}
          existingNames={contacts.map((c) => c.name)}
          existingWallets={contacts}
        />
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "merchantDashboard") {
    return (
      <>
        <MerchantDashboard
          userName={userName}
          piBalance={piBalance}
          onNavigateToAddCustomer={handleNavigateToAddCustomer}
          onNavigateToAddEntry={handleNavigateToAddEntry}
          onNavigateToCustomerLedger={handleNavigateToCustomerLedger}
          onNavigate={handleNavigate}
          isGuest={isGuest}
          contacts={contacts}
          paymentHistory={paymentHistory.items}
          paymentHistoryLoading={paymentHistory.loading}
          paymentHistoryError={paymentHistory.error}
          paymentHistoryHasNext={paymentHistory.hasNext}
          paymentHistoryLoadingMore={paymentHistory.loadingMore}
          onLoadMoreHistory={() => void paymentHistory.loadMore()}
          refreshKey={refreshNonce}
          onAddToContact={(walletAddress) => {
            if (isGuest) { setShowGuestModal(true); return; }
            handleNavigateToAddCustomer("individual", walletAddress);
            setAddContactFromHistory(true);
          }}
        />
        {showNav && <BottomNav activeTab={activeTab} onNavigate={handleNavigate} pulseContacts={pulseContactsNav} pulseHome={pulseHomeNav} pulseSettings={pulseSettingsNav} pulsePay={pulseAddTransaction} />}
        {sharedOverlays}
        <Toaster position="bottom-center" />
      </>
    );
  }

  if (currentScreen === "dashboard") {
    return (
      <>
        <Dashboard
          userName={userName}
          piBalance={piBalance}
          totalDebit={totalDebit}
          totalCredit={totalCredit}
          onNavigateToAddCustomer={handleNavigateToAddCustomer}
          onNavigateToAddEntry={handleNavigateToAddEntry}
          onNavigateToAutoEntry={handleNavigateToAutoEntry}
          onNavigateToCustomerLedger={(customerName, contactId, transactionId) => {
            handleNavigateToCustomerLedger(customerName, contactId);
            setFocusTransactionId(transactionId);
          }}
          recentTransactions={recentTransactions}
          latestPayments={latestPayments}
          userId={bk.user?.id}
          contacts={contacts}
          onNavigate={handleNavigate}
          isGuest={isGuest}
          isPremium={isPremium}
          onOpenPremiumModal={() => setShowPremiumModal(true)}
          userWalletAddress={bk.user?.walletPublicKey ?? ""}
          onboardingMessage={onboardingMessage}
          onboardingBellOpened={onboardingBellOpened}
          onOnboardingBellOpened={(message) => {
            if (message === "wallet" && !onboarding.walletBellOpened) updateOnboarding({ walletBellOpened: true });
            if (message === "contact" && !onboarding.contactSeen) updateOnboarding({ contactSeen: true });
            if (message === "transaction" && !onboarding.transactionSeen) updateOnboarding({ transactionSeen: true });
          }}
          onOpenWalletSettings={() => {
            setOpenWalletSettings(true);
            handleNavigate("settings");
          }}
          pulseAddContact={pulseAddContact}
          pulseAddTransaction={pulseAddTransaction}
          checkIn={checkIn}
          onCheckInToday={handleCheckInToday}
          onGuestCalendar={() => setShowGuestModal(true)}
          checkInLocked={onboardingMessage !== null}
          checkInReward={checkInReward}
          onCloseCheckInReward={() => setCheckInReward(null)}
          onAddContactTapped={() => {
            if (pulseAddContact) updateOnboarding({ addContactTapped: true });
          }}
        />
        {showNav && <BottomNav activeTab={activeTab} onNavigate={handleNavigate} pulseContacts={pulseContactsNav} pulseHome={pulseHomeNav} pulseSettings={pulseSettingsNav} pulsePay={pulseAddTransaction} />}
        {sharedOverlays}
        <Toaster position="bottom-center" />
      </>
    );
  }

  // ── Restoring a saved session (avoid flashing the login screen) ──
  if (bk.restoringSession) {
    return (
      <div className="bg-background" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "16px" }}>
        <style>{`@keyframes bk-restore-spin { to { transform: rotate(360deg); } }`}</style>
        <div
          aria-label="Loading"
          style={{ width: "40px", height: "40px", borderRadius: "9999px", border: "4px solid rgba(89,44,22,0.25)", borderTopColor: "#592C16", animation: "bk-restore-spin 0.8s linear infinite" }}
        />
        <p className="text-sm text-gray-500 dark:text-muted-foreground">Loading your app...</p>
      </div>
    );
  }

  // ── Login Screen ──────────────────────────────────────────────────
  return (
    <div className="bg-background" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Dancing+Script:wght@600&display=swap');
        @keyframes logo-zoom-out {
          0%   { transform: scale(1.4); opacity: 0; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes text-reveal {
          0%   { clip-path: inset(-10px 100% -10px -10px); opacity: 0; }
          1%   { opacity: 1; }
          100% { clip-path: inset(-10px -10px -10px -10px); opacity: 1; }
        }
        @keyframes pen-appear-slide {
          0%   { left: -2.8rem; opacity: 0; }
          1%   { opacity: 1; }
          100% { left: calc(100% - 0.2rem); opacity: 1; }
        }
        .logo-title-container {
          animation: logo-zoom-out 1.2s cubic-bezier(0.25, 1, 0.5, 1) forwards;
        }
        .write-container {
          position: relative;
          display: inline-block;
          white-space: nowrap;
        }
        .write-text {
          display: inline-block;
          white-space: nowrap;
          padding-left: 4px;
          clip-path: inset(-10px 100% -10px -10px);
          opacity: 0;
          animation: text-reveal 2.2s cubic-bezier(0.4, 0, 0.2, 1) 1.2s forwards;
        }
        .write-pen-wrapper {
          position: absolute;
          top: 50%;
          transform: translateY(-60%);
          left: -2.8rem;
          width: 2.8rem;
          height: 2.8rem;
          min-width: 2.8rem;
          min-height: 2.8rem;
          flex-shrink: 0;
          opacity: 0;
          animation: pen-appear-slide 2.2s cubic-bezier(0.4, 0, 0.2, 1) 1.2s forwards;
        }
      `}</style>
      <div style={{ flex: 1, width: "100%", maxWidth: "448px", margin: "0 auto", padding: "0 24px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between" }}>

        {/* Section 1: Large Logo at top with spacing */}
        <div style={{ paddingTop: "6vh", display: "flex", justifyContent: "center", width: "100%" }}>
          <LoginBookLogo titleRef={loginTitleRef} />
        </div>

        {/* Section 2: Title + Tagline — vertically centered in remaining space */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: "100%" }}>
          <LoginLogoTitle titleRef={loginTitleRef} />
          {/* Tagline */}
          <div style={{ marginTop: "16px", display: "flex", flexDirection: "column", alignItems: "center" }}>
            <p className="text-black dark:text-gray-400" style={{ fontSize: "1.45rem", fontFamily: "'Dancing Script', cursive", fontWeight: 600 }}>
              <span className="write-container">
                <span className="write-text">for the bookkeeper in you...</span>
                <span className="write-pen-wrapper">
                  <img
                    src={penFeatherIcon}
                    alt=""
                    style={{ width: "2.8rem", height: "2.8rem", minWidth: "2.8rem", minHeight: "2.8rem", maxWidth: "2.8rem", maxHeight: "2.8rem", objectFit: "contain", flexShrink: 0 }}
                  />
                </span>
              </span>
            </p>
          </div>
        </div>

        {/* Section 3: CTA buttons pushed to bottom */}
        <div style={{ width: "100%", display: "flex", flexDirection: "column", paddingBottom: "5vh" }}>
          {piSignInError && (
            <p className="text-red-500 text-xs text-center" style={{ marginBottom: "16px" }}>{piSignInError}</p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: "32px", width: "100%" }}>
            <button
              id="btn-pi-sign-in"
              onClick={() => void handlePiSignIn()}
              disabled={piSignInLoading}
              className="w-full py-4 px-6 rounded-full text-white font-bold text-lg shadow-lg hover:shadow-xl transition-shadow duration-300 disabled:opacity-60"
              style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
            >
              {piSignInLoading ? "Connecting…" : <span ref={piLabelRef} style={{ fontSize: `${piLabelScale}em`, lineHeight: 1 }}>Connect via Pi</span>}
            </button>
            <button
              ref={guestButtonRef}
              id="btn-guest-login"
              onClick={handleGuestLogin}
              className="w-full py-4 px-6 rounded-full font-bold text-lg shadow-lg hover:shadow-xl transition-shadow duration-300 text-white"
              style={{ background: "linear-gradient(to right, #8A532B, #592C16)" }}
            >
              Continue as Guest
            </button>
          </div>
          {/* Footer links */}
          <div style={{ paddingTop: "28px" }} className="flex justify-center gap-4 text-gray-500 dark:text-gray-400 text-sm">
            <a href="/terms-of-use.html" className="hover:text-gray-700 dark:hover:text-gray-300 transition-colors">Terms of Use</a>
            <span>•</span>
            <a href="/privacy-policy.html" className="hover:text-gray-700 dark:hover:text-gray-300 transition-colors">Privacy Policy</a>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const pullRefreshRef = useRef<(() => Promise<void>) | null>(null);
  return (
    <DarkModeProvider>
      <AppContent pullRefreshRef={pullRefreshRef} />
      <PullToRefresh refreshRef={pullRefreshRef} />
    </DarkModeProvider>
  );
}