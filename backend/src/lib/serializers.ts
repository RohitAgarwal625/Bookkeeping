import type { Contact, FetchPurchase, PaymentIntent, Transaction, User } from "@prisma/client";
import { automaticFetchLimit, PAYMENTS_PER_EARNED_FETCH } from "./limits";

/**
 * Serializers convert Prisma models into API responses.
 * Critically, they convert Prisma `Decimal` -> JS `number` for the frontend.
 * 7 decimal places (Pi precision) fits safely within JS number precision.
 */

export function serializeUser(user: User) {
  return {
    id: user.id,
    piWalletAddress: user.piWalletAddress,
    piUsername: user.piUsername,
    piUid: user.piUid,
    displayName: user.displayName,
    walletPublicKey: user.walletPublicKey,
    walletAddressSaves: user.walletAddressSaves,
    automaticFetches: user.automaticFetches,
    // Free fetches (5), every fetch pack the user bought, 1 per 5 in-app payments sent and
    // those earned with daily check-ins (streakFetches).
    automaticFetchLimit: automaticFetchLimit(user),
    purchasedFetches: user.purchasedFetches,
    // Automatic fetches earned with the monthly daily check-in (never expire).
    streakFetches: user.streakFetches,
    // Confirmed in-app payments the user sent, and how many more earn the next free fetch (1-5).
    inAppPayments: user.inAppPayments,
    paymentsToNextFetch: PAYMENTS_PER_EARNED_FETCH - (user.inAppPayments % PAYMENTS_PER_EARNED_FETCH),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

/** One fetch pack the user bought (GET /api/users/me/fetch-packs). */
export function serializeFetchPurchase(purchase: FetchPurchase) {
  return {
    id: purchase.id,
    productId: purchase.productId,
    amount: Number(purchase.amount.toString()),
    fetches: purchase.fetches,
    txHash: purchase.txHash,
    createdAt: purchase.createdAt.toISOString(),
    // null = not refunded, "pending" = being refunded (fetches already taken back), "refunded".
    refundStatus: purchase.refundStatus as "pending" | "refunded" | null,
    refundTxid: purchase.refundTxid,
    refundedAt: purchase.refundedAt?.toISOString() ?? null,
  };
}

export function serializeTransaction(tx: Transaction) {
  return {
    id: tx.id,
    description: tx.description,
    amount: Number(tx.amount.toString()),
    type: tx.type,
    source: tx.source,
    txHash: tx.txHash,
    piPaymentId: tx.piPaymentId,
    chainPaymentId: tx.chainPaymentId,
    status: tx.status,
    timestamp: tx.timestamp.toISOString(),
    userId: tx.userId,
    contactId: tx.contactId,
  };
}

/**
 * Serialize a Contact. Totals/lastSeen are computed by the raw SQL query
 * and passed in separately (they are not columns on the Contact model).
 */
export function serializeContact(
  contact: Contact,
  computed?: { totalCredit: number; totalDebit: number; lastSeen: Date | null }
) {
  return {
    id: contact.id,
    name: contact.name,
    category: contact.category,
    piWalletAddress: contact.piWalletAddress,
    userId: contact.userId,
    totalCredit: computed?.totalCredit ?? 0,
    totalDebit: computed?.totalDebit ?? 0,
    lastSeen: computed?.lastSeen ? computed.lastSeen.toISOString() : null,
    createdAt: contact.createdAt.toISOString(),
    updatedAt: contact.updatedAt.toISOString(),
  };
}

/**
 * In-app payment intent, for its sender only. Never includes the receiver's user id
 * (or memberId/uid/username): the receiver is shown by wallet address only.
 */
export function serializePaymentIntent(intent: PaymentIntent) {
  return {
    id: intent.id,
    status: intent.status as "pending" | "confirmed" | "failed" | "expired" | "cancelled",
    receiverAddress: intent.receiverAddress,
    amount: intent.amount === null ? null : Number(intent.amount.toString()),
    contactId: intent.contactId,
    createdAt: intent.createdAt.toISOString(),
    expiresAt: intent.expiresAt.toISOString(),
    confirmedAt: intent.confirmedAt ? intent.confirmedAt.toISOString() : null,
    txHash: intent.txHash,
  };
}

/**
 * One Dashboard History row (a confirmed in-app payment, or the viewer's own failed one:
 * status "failed", amount/txHash/confirmedAt of the failed transaction) from the viewer's side. The
 * counterparty is the other side's wallet address plus the viewer's own contact for it;
 * name null means the viewer has no such contact ("Unidentified wallet address").
 */
export function serializeHistoryItem(
  intent: PaymentIntent,
  direction: "sent" | "received",
  counterpartyAddress: string,
  contact: { id: string; name: string } | null
) {
  return {
    id: intent.id,
    status: intent.status === "failed" ? ("failed" as const) : ("confirmed" as const),
    direction,
    amount: intent.amount === null ? 0 : Number(intent.amount.toString()),
    confirmedAt: (intent.confirmedAt ?? intent.createdAt).toISOString(),
    txHash: intent.txHash,
    counterparty: {
      walletAddress: counterpartyAddress,
      contactId: contact?.id ?? null,
      name: contact?.name ?? null,
    },
  };
}
