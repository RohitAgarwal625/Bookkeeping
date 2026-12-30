import type { Response } from "express";

/**
 * Free Automatic fetches (Automatic Transaction scans that added at least one entry) every
 * user gets, for the account's lifetime. Auto Sync's scans don't count.
 */
export const FREE_AUTOMATIC_FETCHES = 5;

/** Every this many confirmed in-app payments a user sends earns them 1 Automatic fetch. */
export const PAYMENTS_PER_EARNED_FETCH = 5;

/** Automatic fetches earned with in-app payments (1 per PAYMENTS_PER_EARNED_FETCH sent). */
export function earnedFetches(user: { inAppPayments: number }): number {
  return Math.floor(user.inAppPayments / PAYMENTS_PER_EARNED_FETCH);
}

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

/**
 * Daily check-in milestones of a month with daysInMonth days: days visited in that calendar month
 * (the user's local time zone). 7, 14, 21, 28 and the whole month (29, 30 or 31 days; a 28-day
 * February has only the four). Each milestone reached adds 1 Automatic fetch (User.streakFetches),
 * so up to 5 a month (4 in a 28-day February).
 */
export function checkInMilestones(daysInMonth: number): number[] {
  return daysInMonth > 28 ? [7, 14, 21, 28, daysInMonth] : [7, 14, 21, 28];
}

/** Automatic fetches earned in a month of daysInMonth days with this many days visited (milestones reached). */
export function streakFetchesForDays(days: number, daysInMonth: number): number {
  return checkInMilestones(daysInMonth).filter((m) => m <= days).length;
}

/**
 * A user's total Automatic fetches: the free ones, every pack they bought, those earned with
 * in-app payments and those earned with daily check-ins.
 */
export function automaticFetchLimit(user: { purchasedFetches: number; inAppPayments: number; streakFetches: number }): number {
  return FREE_AUTOMATIC_FETCHES + user.purchasedFetches + earnedFetches(user) + user.streakFetches;
}

/** 403 AUTOMATIC_FETCH_LIMIT: the user has used all their automatic fetches. */
export function sendAutomaticFetchLimitReached(res: Response, limit: number): void {
  res.status(403).json({
    error: "AUTOMATIC_FETCH_LIMIT",
    message: `You have used all ${limit} automatic fetches.`,
  });
}
