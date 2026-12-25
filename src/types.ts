export interface Transaction {
  id: string;
  description: string;
  amount: number;
  type: "credit" | "debit";
  timestamp: string;
  isNew?: boolean;
  /** Horizon payment id: set on Automatic-scan entries (and their saved rows). */
  chainPaymentId?: string | null;
  /** Automatic-scan entries only: the payment's ISO created_at on the Pi blockchain. */
  chainTimestamp?: string;
  /** Automatic-scan entries only: the payment's full Pi transaction hash (Horizon transaction_hash). */
  chainTxHash?: string;
  /** Pi transaction hash (64 hex, lowercase on saved rows); typed on Manual Transaction or set by the Automatic scan. */
  txHash?: string | null;
  /** Saved rows only: the contact this entry belongs to. */
  contactId?: string | null;
}

export interface Contact {
  id: string;
  name: string;
  category: "individual" | "business";
  piWalletAddress: string;
  txHash?: string;
  lastSeen?: string | null;
  totalCredit: number;
  totalDebit: number;
}


/**
 * Generate display-picture initials from a full name.
 * Uses the FIRST and LAST name initials (e.g. "Rahul Verma" -> "RV").
 * Falls back to a single initial when only one name part is present.
 */
export function getInitials(fullName: string): string {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/** Contact names must be unique per user, ignoring case and extra spaces (the backend checks the same way). */
export function normalizeContactName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Parses timestamp string into unix timestamp (milliseconds).
 * Handles formats like:
 * - "YYYY-MM-DD HH:MM" or "YYYY-MM-DD"
 * - "DD/MM/YYYY, HH:MM" or "DD/MM/YYYY"
 * - Standard Date string format
 */
export function parseTransactionTimestamp(timestamp: string): number {
  if (!timestamp) return 0;

  const lower = timestamp.trim().toLowerCase();
  if (lower === "just now" || lower === "now" || lower.includes("just now")) {
    return Date.now();
  }

  // "YYYY-MM-DD HH:MM" or "YYYY-MM-DD"
  if (/^\d{4}-\d{2}-\d{2}/.test(timestamp)) {
    const formatted = timestamp.replace(" ", "T");
    const d = new Date(formatted);
    if (!isNaN(d.getTime())) return d.getTime();
  }

  // "DD/MM/YYYY, HH:MM" or "DD/MM/YYYY"
  if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(timestamp)) {
    const [datePart, timePart] = timestamp.split(",");
    const parts = datePart.trim().split("/");
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const year = parseInt(parts[2], 10);

    let hour = 0;
    let minute = 0;
    if (timePart) {
      const tParts = timePart.trim().split(":");
      hour = parseInt(tParts[0], 10) || 0;
      minute = parseInt(tParts[1], 10) || 0;
    }

    const d = new Date(year, month - 1, day, hour, minute);
    if (!isNaN(d.getTime())) return d.getTime();
  }

  const d = new Date(timestamp);
  return isNaN(d.getTime()) ? Date.now() : d.getTime();
}

/**
 * Sorts transactions by timestamp in descending order (newest first, oldest last).
 * New transactions are mixed in by their actual date, not pinned to the top.
 */
export function sortTransactionsDescending(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort((a, b) => {
    return parseTransactionTimestamp(b.timestamp) - parseTransactionTimestamp(a.timestamp);
  });
}

export const initialContacts: Contact[] = [];
/* Commented mock data for reference:
export const initialContacts: Contact[] = [
  {
    id: "1",
    name: "Chengdiao Fan",
    category: "individual",
    piWalletAddress: "0x8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e",
    txHash: "0x321fed654cba987fed654cba987fed654cba987fe",
    lastSeen: "Feb 15, 2026",
    totalCredit: 680.50,
    totalDebit: 0,
  },
  {
    id: "2",
    name: "Nicolas Kokkalis",
    category: "individual",
    piWalletAddress: "0x1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d",
    txHash: "0x123abc456def789abc123def456789abc123def456",
    lastSeen: "Feb 18, 2026",
    totalCredit: 1875.00,
    totalDebit: 0,
  },
  {
    id: "3",
    name: "Pavel Durov",
    category: "individual",
    piWalletAddress: "0x9f8e7d6c5b4a3e2d1c0b9a8f7e6d5c4b3a2e1d0c",
    txHash: "0xdef789abc123def456789abc123def456789abc123",
    lastSeen: "Feb 19, 2026",
    totalCredit: 450.00,
    totalDebit: 730.50,
  },
  {
    id: "4",
    name: "Satoshi Nakamoto",
    category: "individual",
    piWalletAddress: "0x7a8f9c3e4b5d6a1e2f3a4b5a6d7e8f9a0b1c2d3e",
    txHash: "0xabc123def456789abc123def456789abc123def456789",
    lastSeen: "Feb 20, 2026",
    totalCredit: 1350.00,
    totalDebit: 200.00,
  },
  {
    id: "5",
    name: "Vitalik Buterin",
    category: "individual",
    piWalletAddress: "0x5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f",
    txHash: "0x789def123abc456def789abc123def456789abc123",
    lastSeen: "Feb 17, 2026",
    totalCredit: 320.00,
    totalDebit: 515.75,
  },
];
*/

// ─── API / Backend Types ────────────────────────────────────────────────────

export interface User {
  id: string;
  /** Holds the Pi uid (the backend's User.piWalletAddress), not a wallet address. */
  piWalletAddress: string;
  displayName?: string | null;
  /** The user's own public Pi wallet address (G...), entered in Settings -> Profile. */
  walletPublicKey?: string | null;
  /** New wallet addresses saved so far (first entry = 1); at 3 further changes are refused. */
  walletAddressSaves?: number;
  /** Automatic fetches used (scans that added at least one entry); lifetime, never reset. */
  automaticFetches?: number;
  /** Automatic fetches allowed: the free ones plus every fetch pack bought. */
  automaticFetchLimit?: number;
  /** Automatic fetches bought with Pi (fetch packs). */
  purchasedFetches?: number;
  /** Confirmed in-app payments the user sent; every 5 earn 1 free Automatic fetch. */
  inAppPayments?: number;
  /** In-app payments still to send to earn the next free fetch (1-5). */
  paymentsToNextFetch?: number;
  /** Automatic fetches earned with daily check-ins (lifetime, never expire). */
  streakFetches?: number;
  createdAt: string;
}

/** POST /api/users/me/check-in: this month's check-in calendar (days visited in the user's own time zone). */
export interface CheckInResult {
  /** "YYYY-MM" */
  month: string;
  daysInMonth: number;
  /** Day-of-month numbers checked in this month, ascending. */
  days: number[];
  daysVisited: number;
  /** Fetches earned this month (1 per milestone reached, max 5). */
  earnedThisMonth: number;
  /** Fetches earned by this check-in (0 or 1): shows the celebration. */
  earnedNow: number;
  /** Next milestone above daysVisited in this month, or null. */
  nextMilestone: number | null;
  milestones: number[];
  user: User;
}

/** A fetch pack on sale (GET /api/users/me/fetch-packs); prices come only from the server. */
export interface FetchPack {
  productId: string;
  /** Price in Pi. */
  amount: number;
  /** Automatic fetches it adds. */
  fetches: number;
}

/** A fetch pack the user bought with Pi. Not a ledger entry. */
export interface FetchPurchase {
  id: string;
  productId: string;
  amount: number;
  fetches: number;
  txHash: string | null;
  createdAt: string;
  /** null = not refunded; "pending" = refund being sent (fetches already taken back); "refunded". */
  refundStatus: "pending" | "refunded" | null;
  /** The refund's Pi blockchain transaction (A2U). */
  refundTxid: string | null;
  refundedAt: string | null;
}

export interface FetchPacksResponse {
  packs: FetchPack[];
  /** Newest first. */
  purchases: FetchPurchase[];
}

export interface AuthResponse {
  user: User;
  sessionToken: string;
}

/** POST /api/auth/pi: session issued after the backend verified the Pi accessToken with Pi (/v2/me). */
export interface PiLoginResponse extends AuthResponse {
  expiresAt: string;
  piUser: { uid: string; username: string };
}

export interface CreateContactInput {
  name: string;
  piWalletAddress: string;
  category: "individual" | "business";
}

/** The backend can change only the name and category (the wallet address is fixed). */
export interface UpdateContactInput {
  name?: string;
  category?: "individual" | "business";
}

export interface CreateTransactionInput {
  contactId?: string;
  type: "credit" | "debit";
  amount: number;
  description: string;
  idempotencyKey: string;
  /** ISO 8601 UTC time of the entry; the server uses the current time when it's missing. */
  timestamp?: string;
  /** Optional Pi transaction hash (64 hex characters); the server stores it lowercase. */
  txHash?: string;
}

/** One Automatic-scan entry sent to POST /api/transactions/import. */
export interface ImportTransactionEntry {
  chainPaymentId: string;
  description: string;
  amount: number;
  type: "credit" | "debit";
  /** ISO datetime of the payment on the Pi blockchain; saved as the entry's date. */
  timestamp: string;
  /** Optional full tx hash (64 hex); a manual entry with a hash links only to the payment with that hash. */
  txHash?: string;
}

/** POST /api/transactions/import: rows created now; already-saved payments are skipped. */
export interface ImportTransactionsResponse {
  transactions: Transaction[];
  added: number;
  skipped: number;
  /** Scanned payments that were made via the app (confirmed in-app payments), saved now or before. */
  inApp: number;
}

export interface TransactionSummary {
  totalCredit: number;
  totalDebit: number;
  balance: number;
  transactionCount: number;
}

export interface Paginated<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}


// ─── In-app payments (POST /api/payments/intents, GET /api/payments/history) ──

/** "failed": the payment's transaction failed on the Pi blockchain (nothing was sent). */
export type PaymentIntentStatus = "pending" | "confirmed" | "failed" | "expired" | "cancelled";

/** A payment the user started from Pay (contacts) or Pay via QR; the server confirms it on the blockchain. */
export interface PaymentIntent {
  id: string;
  status: PaymentIntentStatus;
  receiverAddress: string;
  /** null for Pay via QR (the amount is typed in the Pi Wallet). */
  amount: number | null;
  contactId: string | null;
  createdAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  txHash: string | null;
}

export interface CreatePaymentIntentInput {
  receiverAddress: string;
  /** Sent as the typed string (no float rounding); > 0, at most 7 decimals. */
  amount?: number | string;
  contactId?: string;
}

/** One in-app payment in Dashboard History: confirmed (sent or received), or the user's own failed one. */
export interface PaymentHistoryItem {
  id: string;
  /** "failed": its transaction failed on the Pi blockchain (only the sender sees it). */
  status: "confirmed" | "failed";
  direction: "sent" | "received";
  amount: number;
  confirmedAt: string;
  txHash: string | null;
  counterparty: {
    walletAddress: string;
    /** The viewer's contact with that address, if saved. */
    contactId: string | null;
    /** That contact's name; null → "Unidentified wallet address". */
    name: string | null;
  };
}

export interface PaymentHistoryPage {
  data: PaymentHistoryItem[];
  pagination: { page: number; limit: number; total: number; hasNext: boolean };
}
