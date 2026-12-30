import { z } from "zod";
import { sanitizedString, stellarPublicKey, walletAddress } from "./common";

/**
 * Login id (the Pi uid, see PROGRESS §9 #2). Stricter than `walletAddress`: no whitespace,
 * control characters or markup, so " x" can't become a look-alike account of "x".
 */
const loginId = walletAddress.regex(
  /^[^\s\u0000-\u001f\u007f<>"'`]+$/,
  "Must not contain spaces, control characters or < > \" ' `"
);

export const getUserSchema = z.object({
  params: z.object({
    walletAddress: loginId,
  }),
});

export const updateUserSchema = z.object({
  params: z.object({
    walletAddress,
  }),
  body: z.object({
    displayName: sanitizedString(1, 100),
  }),
});

/** PUT /api/users/me/wallet: set (or clear with null) the user's own public wallet address (confirmReset: see updateMyWallet). */
export const updateWalletSchema = z.object({
  body: z.object({
    walletPublicKey: stellarPublicKey.nullable(),
    // Required (true) to change an address the user already has: that wipes their ledger.
    confirmReset: z.boolean().optional(),
  }),
});

/** POST /api/users/me/fetch-purchases/:id/refund */
export const fetchPurchaseIdSchema = z.object({
  params: z.object({ id: z.string().min(1).max(100) }),
});

/** "YYYY-MM-DD" that names a real calendar date (no 2026-02-30). */
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Must be a real calendar date");

/** POST /api/users/me/check-in: today's date in the user's own local time zone. */
export const checkInSchema = z.object({
  body: z.object({ localDate: calendarDate }),
});

/** GET /api/users/me/check-in?localDate=: the calendar of today's month, without checking in. */
export const getCheckInSchema = z.object({
  query: z.object({ localDate: calendarDate }),
});
