import type { Response } from "express";

/**
 * Free Automatic fetches (Automatic Transaction scans that added at least one entry) every
 * user gets, for the account's lifetime. Auto Sync's scans don't count.
 */
// TEMPORARY: 1 so fetch packs can be tested; set back to 25 when testing is done.
export const FREE_AUTOMATIC_FETCHES = 1;

/**
 * Fetch packs a user can buy with Pi (User-to-App payment). The server is the only source of
 * the prices: a payment is accepted only when its metadata.productId names a pack here and
 * its amount equals that pack's amount exactly.
 */
export const FETCH_PACKS = [
  { productId: "fetch_pack_10", amount: 1, fetches: 10 },
  { productId: "fetch_pack_25", amount: 2, fetches: 25 },
  { productId: "fetch_pack_50", amount: 3, fetches: 50 },
  { productId: "fetch_pack_75", amount: 4, fetches: 75 },
  { productId: "fetch_pack_100", amount: 5, fetches: 100 },
] as const;

export type FetchPack = (typeof FETCH_PACKS)[number];

/** The pack with this productId, or undefined. */
export function findFetchPack(productId: unknown): FetchPack | undefined {
  return FETCH_PACKS.find((p) => p.productId === productId);
}

/** A user's total Automatic fetches: the free ones plus every pack they bought. */
export function automaticFetchLimit(user: { purchasedFetches: number }): number {
  return FREE_AUTOMATIC_FETCHES + user.purchasedFetches;
}

/** 403 AUTOMATIC_FETCH_LIMIT: the user has used all their automatic fetches. */
export function sendAutomaticFetchLimitReached(res: Response, limit: number): void {
  res.status(403).json({
    error: "AUTOMATIC_FETCH_LIMIT",
    message: `You have used all ${limit} automatic fetches.`,
  });
}
