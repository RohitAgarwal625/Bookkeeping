import type { Response } from "express";

/**
 * Automatic fetches (Automatic Transaction scans that added at least one entry) allowed
 * per user, for the account's lifetime. Auto Sync's scans don't count.
 */
export const AUTOMATIC_FETCH_LIMIT = 25;

/** 403 AUTOMATIC_FETCH_LIMIT: the user has used all their automatic fetches. */
export function sendAutomaticFetchLimitReached(res: Response): void {
  res.status(403).json({
    error: "AUTOMATIC_FETCH_LIMIT",
    message: `You have used all ${AUTOMATIC_FETCH_LIMIT} automatic fetches.`,
  });
}
