import { Router } from "express";
import { checkIn, countAutomaticFetch, getCheckIn, getFetchPacks, getMe, getOrCreateUser, logout, updateMyWallet, updateUser } from "../controllers/users.controller";
import { refundFetchPurchase } from "../controllers/fetchRefunds.controller";
import { sessionAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { checkInSchema, fetchPurchaseIdSchema, getCheckInSchema, getUserSchema, updateUserSchema, updateWalletSchema } from "../schemas/user.schema";
import { authLimiter, readLimiter, writeLimiter } from "../middleware/rateLimiter";

const router = Router();

// Authenticated: save the user's own public Pi wallet address (Settings -> Profile).
// sessionAuth runs first so the write limit is counted per user, not per IP.
router.put(
  "/me/wallet",
  sessionAuth,
  writeLimiter,
  validate(updateWalletSchema),
  updateMyWallet
);

// Authenticated: count one Automatic fetch (a scan that added at least one entry).
router.post("/me/automatic-fetches", sessionAuth, writeLimiter, countAutomaticFetch);

// Authenticated: daily check-in (once per local calendar day); days visited in a month earn
// Automatic fetches at 7, 14, 21, 28 days and the whole month (checkInMilestones).
router.post("/me/check-in", sessionAuth, writeLimiter, validate(checkInSchema), checkIn);
// Authenticated: this month's calendar without checking in (shown before the user taps today).
router.get("/me/check-in", sessionAuth, readLimiter, validate(getCheckInSchema), getCheckIn);

// Authenticated: the fetch packs on sale and the user's own purchases.
// Must stay above GET /:walletAddress, like /me.
router.get("/me/fetch-packs", sessionAuth, readLimiter, getFetchPacks);

// Authenticated: refund one of the user's fetch packs (A2U Pi payment from the app wallet).
router.post("/me/fetch-purchases/:id/refund", sessionAuth, writeLimiter, validate(fetchPurchaseIdSchema), refundFetchPurchase);

// Authenticated: the signed-in user (restores the session after a page reload).
// Must stay above GET /:walletAddress, or "me" would be taken as a wallet address.
router.get("/me", sessionAuth, readLimiter, getMe);

// Authenticated: sign out (deletes the current session only).
router.post("/logout", sessionAuth, writeLimiter, logout);

// Express also runs GET handlers for HEAD. A HEAD must not create a user or a session.
router.head("/:walletAddress", (_req, res) => {
  res.set("Allow", "GET").status(405).end();
});

// Unauthenticated: login / upsert user.
router.get(
  "/:walletAddress",
  authLimiter,
  validate(getUserSchema),
  getOrCreateUser
);

// Authenticated: update profile.
router.put(
  "/:walletAddress",
  sessionAuth,
  writeLimiter,
  validate(updateUserSchema),
  updateUser
);

export default router;
