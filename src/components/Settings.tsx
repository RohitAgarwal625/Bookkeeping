import {
  AlertTriangle,
  ArrowLeft,
  User,
  Moon,
  HelpCircle,
  Info,
  LogOut,
  ChevronRight,
  Copy,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Edit2,
  X,
  Pencil,
  Check,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "../lib/api";
import { Switch } from "./ui/switch";
import { useDarkMode } from "../contexts/DarkModeContext";
import { checkPiAccountExists, cleanWalletInput, isPiPublicKey, PI_NETWORK } from "../lib/piBlockchain";
import { getInitials } from "../types";

interface SettingsProps {
  userName: string;
  piWalletAddress: string;
  onBack: () => void;
  onNavigate: (screen: string) => void;
  onLogout: () => void;
  isGuest?: boolean;
  onTriggerGuestModal?: () => void;
  isPremium?: boolean;
  onOpenPremiumModal?: () => void;
  /** Saves the user's own public Pi wallet address; throws with a readable message on failure. */
  onSaveWalletAddress?: (address: string, confirmReset?: boolean) => Promise<void>;
  /** New wallet addresses saved so far (first entry = 1). At 3 the pencil says the limit is reached. */
  walletAddressSaves?: number;
  /** Display Name saved on the backend (null/undefined when not loaded). */
  savedDisplayName?: string | null;
  /** Saves the Display Name on the backend; throws on failure. */
  onSaveDisplayName?: (name: string) => Promise<void>;
  /** Open straight on Profile with the wallet address editor open (Home bell's first-steps message). */
  openWalletEditor?: boolean;
  /** Called once openWalletEditor has been acted on. */
  onWalletEditorOpened?: () => void;
  /** First-steps guide: open the wallet address info box by itself the next time Profile shows. */
  autoShowWalletInfo?: boolean;
  /** Called once the info box was opened automatically. */
  onWalletInfoAutoShown?: () => void;
}

/** Saves of a new wallet address allowed: the first entry plus two changes (matches the backend). */
const WALLET_SAVE_LIMIT = 3;

const faqData = [
  {
    id: "faq1",
    question: "What is Pi Bookkeeping Web3?",
    answer:
      "Pi Bookkeeping Web3 is a decentralized bookkeeping application built on the Pi Network. It allows merchants and individuals to track transactions, manage customer ledgers, and generate reports — all secured via the Pi blockchain.",
  },
  {
    id: "faq2",
    question: "How do I connect my Pi Wallet?",
    answer:
      "On the login screen, tap 'Connect Pi Wallet'. The app will communicate with the Pi Browser SDK to verify your identity. Your wallet address is used as your unique ID — no passwords needed.",
  },
  {
    id: "faq3",
    question: "Are my transactions secure?",
    answer:
      "Yes. All transactions are recorded on the Pi blockchain, which is immutable and decentralized. Only you and the counterparty have access to your specific transaction data.",
  },
  {
    id: "faq4",
    question: "Can I use the app without a Pi Wallet?",
    answer:
      "You can explore the app as a guest, but core features like recording transactions, customer ledgers, and wallet-based verification require a connected Pi Wallet.",
  },
  {
    id: "faq5",
    question: "How do I add a new customer?",
    answer:
      "Go to the Dashboard and tap 'Add Customer' under Quick Actions. Fill in the customer's name and their Pi Wallet address, then tap Save. They'll appear in your customer list immediately.",
  },
  {
    id: "faq6",
    question: "What does Credit and Debit mean here?",
    answer:
      "Credit means the customer owes you Pi (you gave them goods/services on credit). Debit means you owe the customer Pi (they gave you something on credit). Think of it from your perspective as the merchant.",
  },
  {
    id: "faq7",
    question: "How do I export my reports?",
    answer:
      "Go to the Analyze screen and tap 'Export Report (PDF)' at the bottom. The report includes your transaction history, top customers, and overall balance summary.",
  },
  {
    id: "faq8",
    question: "Is my data stored locally or on the cloud?",
    answer:
      "Transaction data is anchored to the Pi blockchain for auditability. Local data (like profile photo and name) is stored securely on your device using encrypted local storage.",
  },
];

type ActiveSubScreen = null | "editProfile" | "faqs" | "aboutUs";

export function Settings({
  userName: initialUserName,
  piWalletAddress,
  onBack,
  onNavigate,
  onLogout,
  isGuest,
  onTriggerGuestModal,
  isPremium = false,
  onOpenPremiumModal,
  onSaveWalletAddress,
  walletAddressSaves = 0,
  savedDisplayName,
  onSaveDisplayName,
  openWalletEditor: openWalletEditorOnMount = false,
  onWalletEditorOpened,
  autoShowWalletInfo = false,
  onWalletInfoAutoShown,
}: SettingsProps) {
  const { isDarkMode, toggleDarkMode } = useDarkMode();
  const [copied, setCopied] = useState(false);
  const [activeSubScreen, setActiveSubScreen] = useState<ActiveSubScreen>(null);

  // Landing on Settings always starts at the top (the browser otherwise keeps the previous screen's scroll).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Edit Profile state
  // The backend default "Pioneer User" means the user never set one: fall back to the Pi username.
  const resolvedDisplayName = savedDisplayName && savedDisplayName !== "Pioneer User" ? savedDisplayName : initialUserName;
  const [displayName, setDisplayName] = useState(resolvedDisplayName);
  const [editingName, setEditingName] = useState(resolvedDisplayName);
  const [isEditingName, setIsEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  useEffect(() => {
    setDisplayName(resolvedDisplayName);
  }, [resolvedDisplayName]);
  const [showDisplayNameInfo, setShowDisplayNameInfo] = useState(false);

  // FAQs state
  const [openFaq, setOpenFaq] = useState<string | null>(null);

  const truncatedAddress = piWalletAddress
    ? (piWalletAddress.length > 10 ? `${piWalletAddress.slice(0, 5)}.....${piWalletAddress.slice(-5)}` : piWalletAddress)
    : "-";

  const handleCopyAddress = () => {
    navigator.clipboard.writeText(piWalletAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Own wallet address (Pi doesn't share it with apps, so the user enters it here)
  const [isEditingWallet, setIsEditingWallet] = useState(false);
  const [walletInput, setWalletInput] = useState("");
  const [walletError, setWalletError] = useState<string | null>(null);
  const [savingWallet, setSavingWallet] = useState(false);
  const [walletValidated, setWalletValidated] = useState(false);
  const [showWalletInfo, setShowWalletInfo] = useState(false);
  // "Change wallet address" warns first: a new address wipes the ledger.
  const [showWalletChangeWarning, setShowWalletChangeWarning] = useState(false);
  const networkName = PI_NETWORK === "testnet" ? "Pi Testnet" : "Pi Mainnet";

  // Home bell's first-steps message: land on Profile with the wallet address editor open.
  useEffect(() => {
    if (!openWalletEditorOnMount) return;
    setActiveSubScreen("editProfile");
    if (!isGuest && !piWalletAddress) {
      setWalletInput("");
      setWalletError(null);
      setWalletValidated(false);
      setIsEditingWallet(true);
    }
    onWalletEditorOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openWalletEditorOnMount]);

  // First-steps guide: the first time Profile shows (via the bell message or the Settings tab), the info box opens by itself.
  useEffect(() => {
    if (activeSubScreen !== "editProfile" || !autoShowWalletInfo) return;
    setShowWalletInfo(true);
    onWalletInfoAutoShown?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSubScreen, autoShowWalletInfo]);

  const startEditingWallet = () => {
    if (isGuest) {
      onTriggerGuestModal?.();
      return;
    }
    if (piWalletAddress) {
      // The first entry plus two changes: a fourth address is refused (the backend enforces it too).
      if (walletAddressSaves >= WALLET_SAVE_LIMIT) {
        toast.error("You have reached the limit.");
        return;
      }
      setShowWalletChangeWarning(true);
      return;
    }
    openWalletEditor();
  };

  const openWalletEditor = () => {
    setWalletInput("");
    setWalletError(null);
    setWalletValidated(false);
    setIsEditingWallet(true);
  };

  // Validate → Save → Change. "Validate" checks the address on the Pi blockchain
  // (same check as Add Pioneer); only a validated address can be saved.
  const handleValidateWallet = async () => {
    if (isGuest) {
      onTriggerGuestModal?.();
      return;
    }
    if (savingWallet) return;
    const address = cleanWalletInput(walletInput);
    if (!isPiPublicKey(address)) {
      setWalletError("This isn't a Pi wallet address. It starts with G and is 56 characters long.");
      return;
    }
    setSavingWallet(true);
    setWalletError(null);
    try {
      const result = await checkPiAccountExists(address);
      if (result === "exists") {
        setWalletInput(address); // save exactly the address that was checked
        setWalletValidated(true);
      } else if (result === "missing") {
        setWalletError(`No wallet with this address exists on ${networkName}. Please check it.`);
      } else {
        setWalletError("Couldn't reach the Pi blockchain to check this address. Please try again.");
      }
    } finally {
      setSavingWallet(false);
    }
  };

  const handleSaveWallet = async () => {
    if (!walletValidated || savingWallet) return;
    const address = cleanWalletInput(walletInput);
    setSavingWallet(true);
    setWalletError(null);
    try {
      // A different address than the saved one wipes the ledger; the user agreed to that
      // in the warning shown on "Change".
      const changing = !!piWalletAddress && cleanWalletInput(piWalletAddress).toUpperCase() !== address.toUpperCase();
      await onSaveWalletAddress?.(address, changing);
      setIsEditingWallet(false);
      setWalletValidated(false);
      setWalletInput("");
      toast.success("Wallet address saved");
    } catch (err) {
      if (err instanceof ApiError && err.code === "WALLET_ALREADY_USED") {
        // Each wallet address can belong to only one account.
        setWalletError("This wallet address is already linked to another account.");
      } else if (err instanceof ApiError && err.code === "WALLET_CHANGE_LIMIT") {
        setWalletError("You have reached the limit.");
      } else {
        setWalletError(err instanceof Error ? err.message : "Couldn't save the wallet address. Please try again.");
      }
    } finally {
      setSavingWallet(false);
    }
  };

  const handleSaveName = async () => {
    if (isGuest) {
      onTriggerGuestModal?.();
      return;
    }
    const name = editingName.trim();
    if (!name || savingName) return;
    if (name === displayName) {
      setIsEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      await onSaveDisplayName?.(name);
      setDisplayName(name);
      setIsEditingName(false);
      toast.success("Display Name saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save the Display Name. Please try again.");
    } finally {
      setSavingName(false);
    }
  };

  const settingsItems = [
    {
      id: "editProfile",
      label: "Profile",
      icon: User,
      iconColor: "text-black dark:text-foreground",
      iconBg: "bg-gray-100 dark:bg-secondary",
    },
    {
      id: "faqs",
      label: "FAQs",
      icon: HelpCircle,
      iconColor: "text-black dark:text-foreground",
      iconBg: "bg-gray-100 dark:bg-secondary",
    },
    {
      id: "aboutUs",
      label: "About Us",
      icon: Info,
      iconColor: "text-black dark:text-foreground",
      iconBg: "bg-gray-100 dark:bg-secondary",
    },
  ];

  // ── EDIT PROFILE SUB-SCREEN ──────────────────────────────────────────
  if (activeSubScreen === "editProfile") {
    return (
      <div className="size-full flex flex-col bg-gradient-to-b from-white to-[#F5EDE6]/30 dark:from-[#0F1115] dark:to-[#0F1115]">
        <header style={{ position: "sticky", top: 0, zIndex: 20 }} className="bg-white dark:bg-card shadow-sm px-6 py-4 flex justify-between items-center border-b border-transparent dark:border-border">
          <div className="w-10 flex-shrink-0">
            <button
              onClick={() => setActiveSubScreen(null)}
              className="p-1 hover:bg-gray-100 dark:hover:bg-secondary rounded-full transition-colors"
            >
              <ArrowLeft className="w-6 h-6 text-gray-700 dark:text-foreground" />
            </button>
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-foreground flex-1 text-center">Profile</h1>
          <div className="w-10 flex-shrink-0" aria-hidden="true" />
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-8 flex flex-col items-center gap-6" style={{ paddingBottom: "111px" }}>
          {/* Profile Avatar */}
          <div className="flex flex-col items-center gap-3">
            <div className="w-20 h-20 rounded-full flex items-center justify-center shadow-lg overflow-hidden" style={{ background: "linear-gradient(to right, #F3E2D2, #EFC8AC)" }}>
              <span className="text-[#592C16] text-2xl font-bold">{isGuest ? "?" : (displayName ? getInitials(displayName) : "?")}</span>
            </div>
          </div>

          {/* Name Edit */}
          <div className="w-full bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border p-5">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <p className="text-xs text-gray-500 dark:text-muted-foreground uppercase tracking-wider font-medium">
                  Display Name
                </p>
                <button
                  type="button"
                  onClick={() => setShowDisplayNameInfo((v) => !v)}
                  className="flex items-center justify-center w-4 h-4 rounded-full text-gray-900 dark:text-foreground hover:text-[#592C16] transition-colors"
                  aria-label="Display Name info"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
              {!isEditingName && (
                <button
                  onClick={() => {
                    if (isGuest) {
                      onTriggerGuestModal?.();
                    } else {
                      setIsEditingName(true);
                      setEditingName(displayName);
                    }
                  }}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 dark:bg-secondary hover:bg-[#F5EDE6] dark:hover:bg-[#592C16]/30 transition-colors"
                  aria-label="Edit Display Name"
                >
                  <Pencil className="w-3.5 h-3.5 text-gray-500 dark:text-muted-foreground" />
                </button>
              )}
            </div>

            {showDisplayNameInfo && (
              <div className="my-3 w-full bg-gray-100 dark:bg-secondary border border-gray-200 dark:border-border rounded-xl p-3.5 px-4 text-xs text-gray-600 dark:text-muted-foreground leading-relaxed">
                Your Display Name is a customizable label which will be visible to other users of this dApp in the future.
              </div>
            )}

            {isEditingName ? (
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="text"
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void handleSaveName()}
                  autoFocus
                  className="flex-1 px-4 py-2.5 rounded-xl border border-[#592C16] bg-[#F5EDE6] dark:bg-secondary dark:border-[#8A532B]/50 text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-[#592C16] dark:focus:ring-[#8A532B]"
                />
                <button
                  onClick={() => void handleSaveName()}
                  disabled={!editingName.trim() || savingName}
                  className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center disabled:opacity-40"
                >
                  <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
                </button>
                <button
                  onClick={() => { setIsEditingName(false); setEditingName(displayName); }}
                  disabled={savingName}
                  className="w-8 h-8 rounded-full bg-gray-100 dark:bg-secondary flex items-center justify-center"
                >
                  <X className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
                </button>
              </div>
            ) : (
              <p className="text-gray-900 dark:text-foreground font-medium text-base mt-1">
                {displayName || "-"}
              </p>
            )}
          </div>

          {/* Own wallet address: entered by the user (Pi doesn't give it to apps) */}
          <div className="w-full bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5">
                <p className="text-xs text-gray-500 dark:text-muted-foreground uppercase tracking-wider font-medium">
                  Pi Wallet Address
                </p>
                <button
                  type="button"
                  onClick={() => setShowWalletInfo((v) => !v)}
                  className="flex items-center justify-center w-4 h-4 rounded-full text-gray-900 dark:text-foreground hover:text-[#592C16] transition-colors"
                  aria-label="Pi Wallet Address info"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
              {/* Change the saved address: pencil like Display Name */}
              {piWalletAddress && !isEditingWallet && (
                <button
                  onClick={startEditingWallet}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 dark:bg-secondary hover:bg-[#F5EDE6] dark:hover:bg-[#592C16]/30 transition-colors"
                  aria-label="Change Pi Wallet Address"
                >
                  <Pencil className="w-3.5 h-3.5 text-gray-500 dark:text-muted-foreground" />
                </button>
              )}
            </div>

            {showWalletInfo && (
              <div className="mb-3 w-full bg-gray-100 dark:bg-secondary border border-gray-200 dark:border-border rounded-xl p-3.5 px-4 text-xs text-gray-600 dark:text-muted-foreground leading-relaxed">
                Your own public key should be entered here which will be used to scan all the transactions linked to your wallet address.
              </div>
            )}

            {isEditingWallet ? (
              <div>
                <input
                  type="text"
                  value={walletInput}
                  onChange={(e) => { setWalletInput(e.target.value); setWalletError(null); setWalletValidated(false); }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || savingWallet || !walletInput.trim()) return;
                    void (walletValidated ? handleSaveWallet() : handleValidateWallet());
                  }}
                  placeholder="G..."
                  autoFocus
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="Your Pi wallet address"
                  className="w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-secondary border border-gray-200 dark:border-border text-gray-900 dark:text-foreground text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#592C16] dark:focus:ring-[#8A532B] focus:border-transparent transition-all"
                />
                {walletError && (
                  <p className="text-xs text-red-500 dark:text-red-400 mt-2">{walletError}</p>
                )}
                {walletValidated && !walletError && (
                  <p className="text-xs text-green-600 dark:text-green-400 mt-2 flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" /> Wallet address found on {networkName}
                  </p>
                )}
                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() => void (walletValidated ? handleSaveWallet() : handleValidateWallet())}
                    disabled={!walletInput.trim() || savingWallet}
                    className="flex-1 h-12 rounded-xl text-white font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
                  >
                    {savingWallet
                      ? (walletValidated ? "Saving..." : "Validating...")
                      : (walletValidated ? "Save" : "Validate")}
                  </button>
                  {(
                    <button
                      onClick={() => { setIsEditingWallet(false); setWalletError(null); setWalletValidated(false); setWalletInput(""); }}
                      disabled={savingWallet}
                      className="flex-1 h-12 rounded-xl font-bold text-sm text-gray-500 dark:text-muted-foreground border border-gray-200 dark:border-border disabled:opacity-40"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {piWalletAddress && (
                  <div className="flex items-center gap-2">
                    <p className="flex-1 text-gray-700 dark:text-gray-300 text-sm font-mono truncate">
                      {truncatedAddress}
                    </p>
                    <button
                      onClick={handleCopyAddress}
                      className="p-2 hover:bg-gray-100 dark:hover:bg-secondary rounded-lg transition-colors"
                      aria-label="Copy wallet address"
                    >
                      <Copy className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
                    </button>
                  </div>
                )}
                {!piWalletAddress && (
                  <button
                    onClick={startEditingWallet}
                    className="w-full h-12 rounded-xl font-bold text-sm text-white"
                    style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
                  >
                    Enter
                  </button>
                )}
              </>
            )}
          </div>

          {/* Pi Account Info (read-only) */}
          <div className="w-full bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border p-5 space-y-4">
            <p className="text-xs text-gray-500 dark:text-muted-foreground uppercase tracking-wider font-medium">
              Pi Account Info
            </p>
            <div>
              <p className="text-xs text-gray-400 dark:text-muted-foreground mb-1">Username</p>
              <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50 dark:bg-secondary rounded-xl border border-gray-200 dark:border-border">
                <p className="flex-1 text-gray-700 dark:text-gray-300 text-sm">{isGuest ? "@guest_user" : (initialUserName ? `@${initialUserName}` : "-")}</p>
                <span className="text-[10px] text-gray-400 bg-gray-100 dark:bg-secondary/80 px-2 py-0.5 rounded-full">From Pi Auth</span>
              </div>
            </div>
            <p className="text-xs text-gray-400 dark:text-muted-foreground">
              These details are fetched from your Pi Network account and cannot be edited here.
            </p>
          </div>

          {/* Verified badge */}
          <div className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-[#F5EDE6] to-stone-50 dark:from-[#592C16]/20 dark:to-[#8A532B]/20 rounded-full border border-[#592C16]/25 dark:border-[#8A532B]/40">
            <CheckCircle className="w-4 h-4 text-black dark:text-white" />
            <span className="text-sm text-gray-700 dark:text-gray-300">Verified via Pi Authentication</span>
          </div>
        </div>

      {/* Confirm changing the wallet address (wipes the ledger) */}
      {showWalletChangeWarning && (
        <div className="fixed inset-0 flex items-center justify-center px-6" style={{ background: "rgba(0,0,0,0.5)", zIndex: 1000 }}>
          <style>{`@keyframes modal-pop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }`}</style>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-describedby="wallet-change-text"
            className="bg-white dark:bg-card rounded-2xl shadow-2xl dark:border dark:border-border w-full p-6 text-center"
            style={{ maxWidth: "360px", animation: "modal-pop 0.22s cubic-bezier(0.34,1.56,0.64,1) both" }}
          >
            <AlertTriangle className="w-9 h-9 mx-auto mb-3 text-red-600 dark:text-red-400" aria-hidden="true" />
            <p id="wallet-change-text" className="text-sm text-gray-700 dark:text-gray-300 mb-6" style={{ lineHeight: 1.6 }}>
              Changing of Wallet Address will lead to the complete wipe out of your current ledgers with every contact &amp; resetting of your account.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => setShowWalletChangeWarning(false)}
                className="flex-1 h-12 rounded-xl text-white font-bold text-sm"
                style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => { setShowWalletChangeWarning(false); openWalletEditor(); }}
                className="flex-1 h-12 rounded-xl font-bold text-sm text-gray-600 dark:text-muted-foreground border border-gray-200 dark:border-border"
              >
                Proceed
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    );
  }

  // ── FAQs SUB-SCREEN ──────────────────────────────────────────────────
  if (activeSubScreen === "faqs") {
    return (
      <div className="size-full flex flex-col bg-gradient-to-b from-white to-[#F5EDE6]/30 dark:from-[#0F1115] dark:to-[#0F1115]">
        <header style={{ position: "sticky", top: 0, zIndex: 20 }} className="bg-white dark:bg-card shadow-sm px-6 py-4 flex justify-between items-center border-b border-transparent dark:border-border">
          <div className="w-10 flex-shrink-0">
            <button
              onClick={() => setActiveSubScreen(null)}
              className="p-1 hover:bg-gray-100 dark:hover:bg-secondary rounded-full transition-colors"
            >
              <ArrowLeft className="w-6 h-6 text-gray-700 dark:text-foreground" />
            </button>
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-foreground flex-1 text-center">FAQs</h1>
          <div className="w-10 flex-shrink-0" aria-hidden="true" />
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-6" style={{ paddingBottom: "111px" }}>
          {/* Intro banner */}
          <div className="bg-gradient-to-r from-[#592C16]/10 to-[#8A532B]/10 dark:from-[#592C16]/30 dark:to-[#8A532B]/20 rounded-2xl p-4 mb-6 border border-[#592C16]/15 dark:border-[#8A532B]/30">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: "linear-gradient(to right, #592C16, #8A532B)" }}>
                <HelpCircle className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-gray-900 dark:text-foreground font-semibold text-sm">Frequently Asked Questions</p>
                <p className="text-gray-500 dark:text-muted-foreground text-xs mt-0.5">
                  Everything you need to know about Pi Bookkeeping Web3
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {faqData.map((faq) => {
              const isOpen = openFaq === faq.id;
              return (
                <div
                  key={faq.id}
                  className={`bg-white dark:bg-card rounded-2xl shadow-sm dark:shadow-none dark:border transition-all overflow-hidden ${isOpen
                    ? "dark:border-[#8A532B]/40 shadow-md"
                    : "dark:border-border"
                    }`}
                >
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : faq.id)}
                    className="w-full px-5 py-4 flex items-center justify-between text-left"
                  >
                    <span className="text-gray-900 dark:text-foreground text-sm font-medium pr-3 leading-snug">
                      {faq.question}
                    </span>
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${isOpen
                        ? ""
                        : "bg-gray-100 dark:bg-secondary"
                        }`}
                      style={isOpen ? { background: "linear-gradient(to right, #592C16, #8A532B)" } : undefined}
                    >
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-white" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
                      )}
                    </div>
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 border-t border-gray-50 dark:border-border">
                      <p className="text-gray-600 dark:text-muted-foreground text-sm leading-relaxed pt-3">
                        {faq.answer}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="text-xs text-center text-gray-400 dark:text-muted-foreground mt-6 px-4">
            Still have questions? Reach us via Pi Network community channels.
          </p>
        </div>

      </div>
    );
  }

  // ── ABOUT US SUB-SCREEN ──────────────────────────────────────────────
  if (activeSubScreen === "aboutUs") {
    return (
      <div className="size-full flex flex-col bg-gradient-to-b from-white to-[#F5EDE6]/30 dark:from-[#0F1115] dark:to-[#0F1115]">
        <header style={{ position: "sticky", top: 0, zIndex: 20 }} className="bg-white dark:bg-card shadow-sm px-6 py-4 flex justify-between items-center border-b border-transparent dark:border-border">
          <div className="w-10 flex-shrink-0">
            <button
              onClick={() => setActiveSubScreen(null)}
              className="p-1 hover:bg-gray-100 dark:hover:bg-secondary rounded-full transition-colors"
            >
              <ArrowLeft className="w-6 h-6 text-gray-700 dark:text-foreground" />
            </button>
          </div>
          <h1 className="text-base font-bold text-gray-900 dark:text-foreground flex-1 text-center">About Us</h1>
          <div className="w-10 flex-shrink-0" aria-hidden="true" />
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-6" style={{ paddingBottom: "111px" }}>
          {/* Hero */}
          <div className="rounded-2xl p-6 mb-6 text-white shadow-lg" style={{ background: "linear-gradient(to right, #592C16, #8A532B)", boxShadow: "0 6px 24px rgba(89, 44, 22, 0.35)" }}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center">
                <span className="text-white text-xl font-bold">π</span>
              </div>
              <div>
                <h3 className="text-white font-bold text-lg">Pi Bookkeeping Web3</h3>
                <p className="text-white/80 text-xs">v1.0 — Web3 MVP</p>
              </div>
            </div>
            <p className="text-white/90 text-sm leading-relaxed">
              Empowering the Pi Network community with decentralized financial tools for the real economy.
            </p>
          </div>

          {/* What We Do */}
          <div className="bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border p-5 mb-4">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-7 h-7 rounded-full bg-[#F5EDE6] dark:bg-[#592C16]/20 flex items-center justify-center flex-shrink-0">
                <span className="text-sm">⚡</span>
              </div>
              <h3 className="text-gray-900 dark:text-foreground font-semibold">What We Do</h3>
            </div>
            <div className="space-y-3">
              {[
                { icon: "📒", title: "Decentralized Ledgers", desc: "Record credits and debits securely on the Pi blockchain — tamper-proof and auditable." },
                { icon: "🤝", title: "Unified Payments", desc: "One wallet, one ecosystem. Accept Pi payments from any user in the Pi Network globally." },
                { icon: "📊", title: "Real-time Analytics", desc: "Understand your business performance with insightful reports, trends, and transaction history." },
                { icon: "🔐", title: "Trust & Verification", desc: "Wallet-based KYC ensures every transaction is between verified Pi Network members." },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-3">
                  <span className="text-xl flex-shrink-0 mt-0.5">{item.icon}</span>
                  <div>
                    <p className="text-gray-900 dark:text-foreground text-sm font-medium">{item.title}</p>
                    <p className="text-gray-500 dark:text-muted-foreground text-xs mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pi Network */}
          <div className="bg-gradient-to-r from-[#F5EDE6] to-stone-50 dark:from-[#592C16]/20 dark:to-[#8A532B]/10 rounded-2xl p-5 mb-4 border border-[#592C16]/15 dark:border-[#8A532B]/30">
            <p className="text-gray-700 dark:text-gray-300 text-sm leading-relaxed text-center italic">
              "Pi Network is building the world's most inclusive peer-to-peer marketplace, powered by everyday people. We are proud to be part of that journey."
            </p>
          </div>

          <p className="text-xs text-center text-gray-400 dark:text-muted-foreground px-4">
            © 2026 Pi Bookkeeping Web3 · Built with 💜 for the Pi Community
          </p>
        </div>

      </div>
    );
  }

  // ── MAIN SETTINGS SCREEN ─────────────────────────────────────────────
  return (
    <div className="size-full flex flex-col bg-gradient-to-b from-white to-[#F5EDE6]/30 dark:from-[#0F1115] dark:to-[#0F1115]">
      {/* Header */}
      <header style={{ position: "sticky", top: 0, zIndex: 20 }} className="bg-white dark:bg-card shadow-sm px-6 py-4 flex justify-between items-center border-b border-transparent dark:border-border">
        <div className="w-10 flex-shrink-0" aria-hidden="true" />
        <h1 className="text-xl font-bold text-gray-900 dark:text-foreground flex-1 text-center">Settings</h1>
        <div className="w-10 flex-shrink-0" aria-hidden="true" />
      </header>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-6 py-6" style={{ paddingBottom: "111px" }}>
        {/* Profile Section */}
        <div className="bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border p-6 mb-6">
          <div className="flex flex-col items-center mb-4">
            <div className="w-20 h-20 rounded-full flex items-center justify-center shadow-lg mb-3 overflow-hidden" style={{ background: "linear-gradient(to right, #F3E2D2, #EFC8AC)" }}>
              <span className="text-[#592C16] text-2xl font-bold">{isGuest ? "?" : (displayName ? getInitials(displayName) : "?")}</span>
            </div>

            <h3 className="text-gray-900 dark:text-foreground mb-1">{isGuest ? "Guest User" : displayName}</h3>

            <div className="flex items-center gap-2 mb-3">
              {isGuest ? (
                <p className="text-gray-400 dark:text-muted-foreground text-sm italic">No wallet connected</p>
              ) : (
                <>
                  <p className="text-gray-500 dark:text-muted-foreground text-sm font-mono">{truncatedAddress}</p>
                  <button onClick={handleCopyAddress} className="p-1 hover:bg-gray-100 dark:hover:bg-secondary rounded transition-colors">
                    <Copy className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
                  </button>
                </>
              )}
            </div>

            {isGuest ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/20 rounded-full border border-amber-200 dark:border-amber-800/40">
                <span className="text-xs text-amber-700 dark:text-amber-400">Browsing as Guest — Limited Access</span>
              </div>
            ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-[#F5EDE6] to-stone-50 dark:from-[#592C16]/20 dark:to-[#8A532B]/20 rounded-full border border-[#592C16]/25 dark:border-[#8A532B]/40">
              <CheckCircle className="w-3.5 h-3.5 text-black dark:text-white" />
              <span className="text-xs text-gray-700 dark:text-gray-300">Verified via Pi Authentication</span>
            </div>
            )}
          </div>
        </div>

        {/* Settings List */}
        <div className="bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border overflow-hidden mb-6">
          {settingsItems.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id === "editProfile" && isGuest) {
                    onTriggerGuestModal?.();
                  } else {
                    setActiveSubScreen(item.id as ActiveSubScreen);
                  }
                }}
                className={`w-full p-4 flex items-center justify-between hover:bg-gray-50 dark:hover:bg-secondary transition-colors ${index < settingsItems.length - 1 ? "border-b border-gray-100 dark:border-border" : ""
                  }`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-full ${item.iconBg} flex items-center justify-center`}>
                    <Icon className={`w-5 h-5 ${item.iconColor}`} />
                  </div>
                  <span className="text-gray-900 dark:text-foreground">{item.label}</span>
                </div>
                <ChevronRight className="w-5 h-5 text-gray-400 dark:text-muted-foreground" />
              </button>
            );
          })}
        </div>

        {/* Dark Mode Toggle */}
        <div className="bg-white dark:bg-card rounded-2xl shadow-md dark:shadow-none dark:border dark:border-border p-4 mb-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gray-800 dark:bg-yellow-500/20 flex items-center justify-center">
                <svg className="w-5 h-5 text-yellow-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                </svg>
              </div>
              <span className="text-gray-900 dark:text-foreground">Enable Dark Mode</span>
            </div>
            <button
              type="button"
              onClick={toggleDarkMode}
              className="flex-shrink-0 p-0.5 rounded-full border-2 border-black dark:border-black shadow-sm focus:outline-none transition-all"
              aria-label="Toggle dark mode"
            >
              <div className="w-10 h-5 rounded-full bg-white dark:bg-white relative flex items-center px-0.5">
                <div
                  className="w-4 h-4 rounded-full shadow-md transition-transform duration-200"
                  style={{
                    background: "linear-gradient(to right, #592C16, #8A532B)",
                    transform: isDarkMode ? "translateX(20px)" : "translateX(0)",
                  }}
                />
              </div>
            </button>
          </div>
        </div>

        {/* Logout */}
        <div className="text-center mb-4">
          <button
            onClick={onLogout}
            className="flex items-center justify-center gap-2 text-[#D32F2F] dark:text-red-400 hover:opacity-80 transition-opacity mx-auto"
          >
            <LogOut className="w-5 h-5" />
            <span>Log Out</span>
          </button>
          <p className="text-xs text-gray-500 dark:text-muted-foreground mt-2">
            Logging out will disconnect your Pi Account.
          </p>
        </div>

        <div className="text-center pt-4">
          <p className="text-xs text-gray-400 dark:text-muted-foreground">v1.0 Web3 MVP</p>
        </div>
      </div>

    </div>
  );
}