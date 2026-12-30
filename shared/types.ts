/**
 * Shared TypeScript types between frontend and backend.
 * These mirror the Prisma models and API contracts.
 */

export type TransactionType = "credit" | "debit";
export type TransactionSource = "manual" | "pi_network";
export type TransactionStatus =
  | "pending"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";
export type ContactCategory = "individual" | "business";

/** User account — one per Pi wallet address. */
export interface User {
  id: string;
  piWalletAddress: string;
  piUsername: string | null;
  piUid: string | null;
  displayName: string;
  /** The user's own public Pi wallet address (G...), entered in Settings. Pi doesn't share it with apps. */
  walletPublicKey: string | null;
  /** New wallet addresses saved so far (first entry = 1); at 3 further changes are refused. */
  walletAddressSaves: number;
  /** Automatic fetches used (scans that added at least one entry); lifetime, never reset. */
  automaticFetches: number;
  /** Automatic fetches allowed: the free ones, every fetch pack bought, 1 per 5 in-app payments sent and the daily check-in ones. */
  automaticFetchLimit: number;
  /** Automatic fetches bought with Pi (fetch packs). */
  purchasedFetches: number;
  /** Automatic fetches earned with the monthly daily check-in (never expire). */
  streakFetches: number;
  /** Confirmed in-app payments the user sent; every 5 earn 1 free Automatic fetch. */
  inAppPayments: number;
  /** In-app payments still to send to earn the next free fetch (1-5). */
  paymentsToNextFetch: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * POST /api/users/me/check-in { localDate: "YYYY-MM-DD" } (today in the user's own time zone).
 * Days visited in a calendar month earn 1 Automatic fetch at each milestone (7, 14, 21, 28 and the whole month: 29, 30 or 31).
 */
export interface CheckInResult {
  /** "YYYY-MM" of localDate. */
  month: string;
  daysInMonth: number;
  /** Day-of-month numbers checked in this month, ascending. */
  days: number[];
  daysVisited: number;
  /** Automatic fetches earned this month so far (milestones reached). */
  earnedThisMonth: number;
  /** 1 when this call reached a milestone, else 0. */
  earnedNow: number;
  /** Next milestone above daysVisited that fits in this month, or null. */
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

/** Contact belonging to a user. API returns computed totals. */
export interface Contact {
  id: string;
  name: string;
  category: ContactCategory;
  piWalletAddress: string;
  userId: string;
  // Computed by the API (JOIN + GROUP BY), not stored columns:
  totalCredit: number;
  totalDebit: number;
  lastSeen: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Transaction record. */
export interface Transaction {
  id: string;
  description: string;
  amount: number;
  type: TransactionType;
  source: TransactionSource;
  txHash: string | null;
  piPaymentId: string | null;
  /** Horizon payment id; set only on entries saved by the Automatic scan. */
  chainPaymentId: string | null;
  status: TransactionStatus;
  timestamp: string;
  userId: string;
  contactId: string | null;
}

/** Auth response returned by GET /api/users/:walletAddress */
export interface AuthResponse {
  user: User;
  sessionToken: string;
  expiresAt: string;
}

/** POST /api/auth/pi: session issued after the backend verified the Pi accessToken with Pi (/v2/me). */
export interface PiLoginResponse extends AuthResponse {
  expiresAt: string;
  piUser: { uid: string; username: string };
}

/** Dashboard summary. */
/** POST /api/transactions/import body: Automatic-scan entries for one contact (max 100). */
export interface ImportTransactionsInput {
  contactId: string;
  entries: {
    chainPaymentId: string;
    description: string;
    amount: number;
    type: TransactionType;
    /** ISO datetime of the payment on the Pi blockchain (not in the future); saved as the entry's timestamp. */
    timestamp: string;
    /** Optional full tx hash (64 hex); a manual entry with a hash links only to the payment with that hash. */
    txHash?: string;
  }[];
}

/** POST /api/transactions/import response: rows created now; payments saved before are skipped. */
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

/** Standard paginated list response. */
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

/** Standard API error shape. */
export interface ApiError {
  error: string;
  message: string;
  details?: { field: string; message: string }[];
}

/** Request payloads */
export interface CreateContactInput {
  name: string;
  category: ContactCategory;
  piWalletAddress: string;
}

export interface UpdateContactInput {
  name?: string;
  category?: ContactCategory;
}

export interface CreateTransactionInput {
  description: string;
  amount: number;
  type: TransactionType;
  contactId?: string;
  timestamp?: string;
  idempotencyKey: string;
  /** Optional Pi transaction hash (64 hex characters); stored lowercase. */
  txHash?: string;
}

// ---- In-app payments (Pay via contacts / Pay via QR) and Dashboard History ----

/** "failed": the payment's transaction failed on the Pi blockchain (nothing was sent). */
export type PaymentIntentStatus = "pending" | "confirmed" | "failed" | "expired" | "cancelled";

/** POST /api/payments/intents body. amount omitted for Pay via QR. */
export interface CreatePaymentIntentInput {
  receiverAddress: string;
  amount?: number | string; // > 0, at most 7 decimals
  contactId?: string;
}

/** An in-app payment intent (sender's view). Confirmed only from Pi Horizon data, server-side. */
export interface PaymentIntentDTO {
  id: string;
  status: PaymentIntentStatus;
  receiverAddress: string;
  amount: number | null; // null for Pay via QR until confirmed (then the on-chain amount)
  contactId: string | null;
  createdAt: string;
  expiresAt: string; // createdAt + 1h
  confirmedAt: string | null; // the payment's time on the chain
  txHash: string | null;
}

/** One row of GET /api/payments/history (confirmed in-app payments, both sides; the sender's failed ones). */
export interface HistoryItem {
  id: string; // intent id
  status: "confirmed" | "failed"; // failed: the transaction failed on the chain (sender only)
  direction: "sent" | "received";
  amount: number; // the confirmed on-chain amount
  confirmedAt: string;
  txHash: string | null;
  counterparty: {
    walletAddress: string; // the other side's address
    contactId: string | null; // the viewer's contact with that address, if saved
    name: string | null; // null -> "Unidentified wallet address"
  };
}

export interface PaymentHistoryResponse {
  data: HistoryItem[];
  pagination: { page: number; limit: number; total: number; hasNext: boolean };
}
