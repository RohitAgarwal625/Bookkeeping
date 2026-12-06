import { ArrowLeft, BookOpen, Check, X, Pencil, Trash2, Eye, EyeOff } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Contact, getInitials } from "../types";
import { contactsApi } from "../lib/api";

interface ContactDetailsProps {
  contact: Contact;
  onBack: () => void;
  /** Return false (or a promise of false) when the change was not saved; the screen then shows the old value again. */
  onUpdate: (updated: Contact) => void | boolean | Promise<boolean>;
  onNavigateToLedger: (customerName: string, contactId: string) => void;
  onDelete?: (contactId: string) => void;
  hideDeleteButton?: boolean;
  /** false hides the wallet address pencil (the server can't change a saved contact's wallet). */
  canEditWallet?: boolean;
}

export function ContactDetails({
  contact,
  onBack,
  onUpdate,
  onNavigateToLedger,
  onDelete,
  hideDeleteButton = true, // Hide delete contact button for the time being while keeping feature functional
  canEditWallet = true,
}: ContactDetailsProps) {
  const [editingField, setEditingField] = useState<"name" | "wallet" | null>(null);
  const [draftName, setDraftName] = useState(contact.name);
  const [draftWallet, setDraftWallet] = useState(contact.piWalletAddress);

  // Locally track display values so UI reflects saves immediately
  const [displayName, setDisplayName] = useState(contact.name);
  const [displayWallet, setDisplayWallet] = useState(contact.piWalletAddress);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isDraftWalletFocused, setIsDraftWalletFocused] = useState(false);
  const [isDisplayWalletExpanded, setIsDisplayWalletExpanded] = useState(false);
  const [walletCopied, setWalletCopied] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);

  const copyWallet = async () => {
    try {
      await navigator.clipboard.writeText(displayWallet);
    } catch {
      // Fallback for browsers without the async clipboard API
      const ta = document.createElement("textarea");
      ta.value = displayWallet;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setWalletCopied(true);
    // Terracotta, not the default green success style.
    toast("Copied", {
      icon: <Check className="w-4 h-4 text-[#B55A38]" strokeWidth={3} />,
      style: { color: "#B55A38", fontWeight: 600 },
    });
    setTimeout(() => setWalletCopied(false), 1500);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const startLongPress = () => {
    longPressFired.current = false;
    cancelLongPress();
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      longPressTimer.current = null;
      copyWallet();
    }, 600);
  };

  // First tap expands the address; a tap while expanded copies it.
  const handleWalletTap = () => {
    if (longPressFired.current) {
      longPressFired.current = false;
      return;
    }
    if (isDisplayWalletExpanded) copyWallet();
    else setIsDisplayWalletExpanded(true);
  };

  const capitalizeFirst = (val: string) =>
    val.length === 0 ? val : val.charAt(0).toUpperCase() + val.slice(1);

  const handleSaveName = async () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const previousName = displayName;
    setDisplayName(trimmed);
    setEditingField(null);
    const saved = await onUpdate({ ...contact, name: trimmed });
    if (saved === false) setDisplayName(previousName);
  };

  const handleSaveWallet = () => {
    const trimmed = draftWallet.trim();
    if (!trimmed) return;
    setDisplayWallet(trimmed);
    onUpdate({ ...contact, piWalletAddress: trimmed });
    setEditingField(null);
  };

  const handleCancelEdit = () => {
    setDraftName(displayName);
    setDraftWallet(displayWallet);
    setEditingField(null);
  };

  return (
    // minHeight 100dvh: the background reaches the bottom of the screen. With only size-full it
    // stopped above the Open Ledger bar and the plain page colour showed as a line behind it.
    <div className="size-full flex flex-col bg-gradient-to-b from-white to-[#F5EDE6]/30 dark:from-[#0F1115] dark:to-[#0F1115]" style={{ minHeight: "100dvh" }}>
      {/* Header */}
      <header style={{ position: "sticky", top: 0, zIndex: 20 }} className="bg-white dark:bg-card shadow-sm px-6 py-4 flex justify-between items-center border-b border-transparent dark:border-border">
        <button
          onClick={onBack}
          className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-secondary transition-colors"
        >
          <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-foreground" />
        </button>
        <h2 className="text-gray-900 dark:text-foreground font-semibold flex-1 text-center">Contact Details</h2>
        <div className="w-9 h-9 flex-shrink-0" aria-hidden="true" />{/* same width as the back button: keeps the title centred */}
      </header>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-6 pb-28">
          {/* Avatar */}
          <div className="flex justify-center mb-8">
            <div className="w-20 h-20 rounded-full flex items-center justify-center shadow-lg" style={{ background: "linear-gradient(to right, #F3E2D2, #EFC8AC)" }}>
              <span className="text-[#592C16] text-2xl font-bold">{getInitials(displayName)}</span>
            </div>
          </div>

          <div className="flex flex-col gap-6 max-w-md mx-auto">

          {/* Pioneer (name) — editable */}
          <div className="bg-white dark:bg-card rounded-2xl shadow-sm dark:shadow-none dark:border dark:border-border p-5">
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-gray-500 dark:text-muted-foreground uppercase tracking-wider font-medium">
                Pioneer
              </label>
              {editingField !== "name" && (
                <button
                  onClick={() => { setDraftName(displayName); setEditingField("name"); }}
                  className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 dark:bg-secondary hover:bg-stone-100 dark:hover:bg-stone-900/30 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5 text-gray-500 dark:text-muted-foreground" />
                </button>
              )}
            </div>

            {editingField === "name" ? (
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="text"
                  value={draftName}
                  autoFocus
                  onChange={(e) => setDraftName(capitalizeFirst(e.target.value))}
                  onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
                  className="flex-1 px-3 py-2 rounded-xl bg-gray-50 dark:bg-secondary border border-[#592C16] dark:border-[#8A532B] text-gray-900 dark:text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-[#592C16] dark:focus:ring-[#8A532B] transition"
                />
                <button
                  onClick={handleSaveName}
                  disabled={!draftName.trim()}
                  className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center disabled:opacity-40"
                >
                  <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
                </button>
                <button
                  onClick={handleCancelEdit}
                  className="w-8 h-8 rounded-full bg-gray-100 dark:bg-secondary flex items-center justify-center"
                >
                  <X className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
                </button>
              </div>
            ) : (
              <p className="text-gray-900 dark:text-foreground font-medium text-base mt-1">{displayName}</p>
            )}
          </div>

          {/* Pi Wallet Address — editable */}
          <div className="bg-white dark:bg-card rounded-2xl shadow-sm dark:shadow-none dark:border dark:border-border p-5">
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-gray-500 dark:text-muted-foreground uppercase tracking-wider font-medium">
                Pi Wallet Address
              </label>
              {editingField !== "wallet" && (
                <div className="flex items-center gap-2">
                  {canEditWallet && (
                    <button
                      onClick={() => { setDraftWallet(displayWallet); setEditingField("wallet"); }}
                      className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 dark:bg-secondary hover:bg-stone-100 dark:hover:bg-stone-900/30 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 text-gray-500 dark:text-muted-foreground" />
                    </button>
                  )}
                  {/* Show / hide the full address (like a password reveal) */}
                  <button
                    onClick={() => setIsDisplayWalletExpanded((v) => !v)}
                    aria-label={isDisplayWalletExpanded ? "Hide full wallet address" : "Show full wallet address"}
                    className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 dark:bg-secondary hover:bg-stone-100 dark:hover:bg-stone-900/30 transition-colors"
                  >
                    {isDisplayWalletExpanded
                      ? <EyeOff className="w-3.5 h-3.5 text-gray-500 dark:text-muted-foreground" />
                      : <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-muted-foreground" />}
                  </button>
                </div>
              )}
            </div>

            {editingField === "wallet" ? (
              <div className="flex items-center gap-2 mt-2">
                <textarea
                  value={!isDraftWalletFocused && draftWallet.length > 10
                    ? `${draftWallet.slice(0, 5)}.....${draftWallet.slice(-5)}`
                    : draftWallet}
                  autoFocus
                  onChange={(e) => setDraftWallet(e.target.value.replace(/[\r\n]/g, ""))}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSaveWallet(); } }}
                  onFocus={() => setIsDraftWalletFocused(true)}
                  onBlur={() => setIsDraftWalletFocused(false)}
                  rows={isDraftWalletFocused && draftWallet.length > 20 ? Math.min(4, Math.max(1, Math.ceil(draftWallet.length / 20))) : 1}
                  className="flex-1 px-3 py-2 rounded-xl bg-gray-50 dark:bg-secondary border border-[#592C16] dark:border-[#8A532B] text-gray-900 dark:text-foreground text-base font-medium font-mono focus:outline-none focus:ring-2 focus:ring-[#592C16] dark:focus:ring-[#8A532B] transition resize-none break-all leading-snug overflow-hidden"
                />
                <button
                  onClick={handleSaveWallet}
                  disabled={!draftWallet.trim()}
                  className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center disabled:opacity-40 flex-shrink-0"
                >
                  <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
                </button>
                <button
                  onClick={handleCancelEdit}
                  className="w-8 h-8 rounded-full bg-gray-100 dark:bg-secondary flex items-center justify-center flex-shrink-0"
                >
                  <X className="w-4 h-4 text-gray-500 dark:text-muted-foreground" />
                </button>
              </div>
            ) : (
              <div
                onClick={handleWalletTap}
                onPointerDown={startLongPress}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onPointerCancel={cancelLongPress}
                onContextMenu={(e) => e.preventDefault()}
                className="cursor-pointer mt-1 min-w-0"
                style={{ userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" } as CSSProperties}
                title={isDisplayWalletExpanded ? "Tap to copy wallet address" : "Tap to show full wallet address, long-press to copy"}
              >
                <p
                  className="text-gray-900 dark:text-foreground font-medium text-base font-mono"
                  style={isDisplayWalletExpanded
                    ? { wordBreak: "break-all", overflowWrap: "anywhere", lineHeight: 1.375 }
                    : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.375 }}
                >
                  {isDisplayWalletExpanded && displayWallet.length > 10 ? (
                    // Full address in two equal lines (28 + 28 for a 56-character key) that end before
                    // the pencil/eye buttons' column: that width (28px buttons, 8px gap, plus 8px) stays
                    // empty on the right, and the font shrinks just enough for a half to fit on one line.
                    <span style={{ display: "block", marginRight: canEditWallet ? "72px" : "36px", containerType: "inline-size" }}>
                      <span style={{ display: "block", whiteSpace: "nowrap", fontSize: "min(1rem, calc(100cqw / 17))" }}>
                        {displayWallet.slice(0, Math.ceil(displayWallet.length / 2))}
                        <br />
                        {displayWallet.slice(Math.ceil(displayWallet.length / 2))}
                      </span>
                    </span>
                  ) : isDisplayWalletExpanded || displayWallet.length <= 10
                    ? displayWallet
                    : `${displayWallet.slice(0, 5)}.....${displayWallet.slice(-5)}`}
                </p>
                {walletCopied && (
                  <p className="text-xs font-medium text-[#B55A38] mt-1">Copied</p>
                )}
              </div>
            )}
          </div>

          {/* Category — non-editable */}
          <div className="bg-white dark:bg-card rounded-2xl shadow-sm dark:shadow-none dark:border dark:border-border p-5">
            <label className="text-xs text-gray-500 dark:text-muted-foreground uppercase tracking-wider font-medium">
              Category
            </label>
            <div className="flex items-center gap-2 mt-2">
              <span className={`w-2.5 h-2.5 rounded-full ${contact.category === "individual" ? "bg-[#592C16]" : "bg-[#8A532B]"}`} />
              <p className="text-gray-900 dark:text-foreground font-medium">{contact.category === "individual" ? "Individual" : "Business"}</p>
            </div>
          </div>

          </div>
      </div>

      {/* Fixed bottom bar — Open Ledger */}
      <div className="fixed bottom-0 left-0 right-0 z-50">
        <div
          style={{ paddingBottom: "calc(38px + env(safe-area-inset-bottom))", paddingTop: "24px", paddingLeft: "20px", paddingRight: "20px" }}
          className="bg-white/90 dark:bg-background/90 backdrop-blur-xl shadow-[0_-8px_32px_rgba(0,0,0,0.07)] dark:shadow-[0_-8px_32px_rgba(0,0,0,0.4)] rounded-t-3xl flex flex-col gap-3"
        >
          <button
            onClick={() => onNavigateToLedger(displayName, contact.id)}
            className="w-full py-4 rounded-2xl text-white font-semibold shadow-md hover:shadow-lg transition-shadow flex items-center justify-center gap-2"
            style={{ background: "linear-gradient(to right, #592C16, #7B3D1E)", boxShadow: "0 6px 24px rgba(89, 44, 22, 0.4)" }}
          >
            Open Ledger
            <BookOpen className="w-5 h-5" />
          </button>
          {!hideDeleteButton && onDelete && (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="w-full py-3 rounded-2xl font-semibold border border-red-200 dark:border-red-800/50 text-red-500 dark:text-red-400 flex items-center justify-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Delete Contact
            </button>
          )}
        </div>
      </div>

      {/* Delete confirmation overlay */}
      {showDeleteConfirm && (
        <div
          className="fixed inset-0 z-[200] backdrop-blur-sm bg-black/50 flex items-center justify-center px-6"
          onClick={() => setShowDeleteConfirm(false)}
        >
          <div
            className="bg-white dark:bg-card rounded-2xl p-6 w-full max-w-[340px] shadow-2xl dark:border dark:border-border"
            style={{ animation: "modal-pop 0.2s cubic-bezier(0.34,1.56,0.64,1) both" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/30 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6 text-red-500" />
            </div>
            <h3 className="text-gray-900 dark:text-foreground font-bold text-center mb-2">Delete Contact?</h3>
            <p className="text-sm text-gray-500 dark:text-muted-foreground text-center mb-6">
              <span className="font-semibold">{displayName}</span> will be removed from your contacts. This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-3 rounded-xl border border-gray-200 dark:border-border text-gray-600 dark:text-muted-foreground font-medium hover:bg-gray-50 dark:hover:bg-secondary transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await contactsApi.remove(contact.id);
                  } catch {
                    // If API fails, still remove from local state
                  } finally {
                    setDeleting(false);
                    setShowDeleteConfirm(false);
                    onDelete!(contact.id);
                    onBack();
                  }
                }}
                className="flex-1 py-3 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold transition-colors disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
