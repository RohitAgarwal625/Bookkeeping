import type { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { serializeFetchPurchase, serializeUser } from "../lib/serializers";
import { automaticFetchLimit, checkInMilestones, FETCH_PACKS, FREE_AUTOMATIC_FETCHES, PAYMENTS_PER_EARNED_FETCH, sendAutomaticFetchLimitReached, streakFetchesForDays } from "../lib/limits";
import { config } from "../lib/config";
import { ledgerLockKey, normalizeAddress } from "../lib/paymentIntents";
import { lockKeys, LOCKED_TX_OPTIONS } from "./transactions.controller";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24h

/**
 * GET /api/users/:walletAddress
 * Upsert user by wallet address, create a session, return { user, sessionToken }.
 * Resolves G-001 (session tokens) and OQ-001 (upsert on GET).
 */
export async function getOrCreateUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // AUD-01: this login trusts whatever id it is given. It stays only for the API tests
    // (ALLOW_UID_LOGIN=true); everyone else signs in with a Pi-verified token (POST /api/auth/pi).
    if (!config.allowUidLogin) {
      res.status(410).json({
        error: "UID_LOGIN_DISABLED",
        message: "This sign-in method was removed. Sign in with Pi instead.",
      });
      return;
    }
    const { walletAddress } = req.params;

    // upsert with an empty update runs as SELECT-then-INSERT, so two first logins at the
    // same moment can both try the INSERT. The loser gets P2002: read the row the winner made.
    const user = await prisma.user
      .upsert({
        where: { piWalletAddress: walletAddress },
        update: {},
        create: { piWalletAddress: walletAddress },
      })
      .catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          return prisma.user.findUniqueOrThrow({ where: { piWalletAddress: walletAddress } });
        }
        throw err;
      });

    const token = randomUUID();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await prisma.session.create({
      data: { token, userId: user.id, expiresAt },
    });

    // The body carries a bearer token: browsers and proxies must not cache it.
    res.set("Cache-Control", "no-store");
    res.status(200).json({
      user: serializeUser(user),
      sessionToken: token,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/users/:walletAddress
 * Update display name. Only the authenticated user may update themselves.
 */
export async function updateUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { walletAddress } = req.params;
    const { displayName } = req.body as { displayName: string };

    // Ownership: authenticated user must match the wallet address in the URL.
    // 404, not 403, for other users (same answer whether or not that user exists).
    if (req.user!.piWalletAddress !== walletAddress) {
      res.status(404).json({ error: "NOT_FOUND", message: "User not found" });
      return;
    }

    const user = await prisma.user.update({
      where: { piWalletAddress: walletAddress },
      data: { displayName },
    });

    res.status(200).json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
}

function sendWalletAlreadyUsed(res: Response): void {
  res.status(409).json({
    error: "WALLET_ALREADY_USED",
    message: "This wallet address is already linked to another account",
  });
}

/** Saves of a new wallet address allowed per user: the first entry plus two changes. */
const WALLET_SAVE_LIMIT = 3;

function sendWalletLimitReached(res: Response): void {
  res.status(409).json({
    error: "WALLET_CHANGE_LIMIT",
    message: "You have reached the limit.",
  });
}

/**
 * PUT /api/users/me/wallet { walletPublicKey, confirmReset? }
 * Save (or clear with null) the signed-in user's own public Pi wallet address.
 * Pi doesn't share it with apps, so the user types it in Settings. It's used to keep
 * only payments between the user's wallet and a contact's wallet (Automatic scan).
 * Unique: one account per address (in-app payments find the receiver by it). An address
 * another user has → 409 WALLET_ALREADY_USED.
 *
 * Changing an address the user already has (to another one, or clearing it) wipes the
 * user's ledger: without confirmReset: true → 409 WALLET_CHANGE_NEEDS_CONFIRM (nothing
 * changes); with it, in one DB transaction: hard-delete all their transactions (soft-deleted
 * ones too) and contacts, cancel their own pending sent intents, set ledgerResetAt = now and
 * save the address → 200 { user, reset: true }. Intents are never deleted (the other party's
 * History keeps them); this user's History hides the ones created before ledgerResetAt.
 * First-time add or the same address again: no wipe, no confirm needed.
 */
export async function updateMyWallet(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const { walletPublicKey, confirmReset } = req.body as {
      walletPublicKey: string | null;
      confirmReset?: boolean;
    };

    const findOtherOwner = async (db: Prisma.TransactionClient): Promise<boolean> => {
      if (walletPublicKey === null) return false;
      const owner = await db.user.findUnique({ where: { walletPublicKey }, select: { id: true } });
      return !!owner && owner.id !== userId;
    };

    if (await findOtherOwner(prisma)) {
      sendWalletAlreadyUsed(res);
      return;
    }

    const current = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { walletPublicKey: true, walletAddressSaves: true },
    });
    const isChange =
      current.walletPublicKey !== null &&
      (walletPublicKey === null || normalizeAddress(walletPublicKey) !== normalizeAddress(current.walletPublicKey));
    // A save that stores a new address (first entry, or a change to a different one) uses up
    // one of the WALLET_SAVE_LIMIT saves. Re-saving the same address or clearing it doesn't.
    const isNewAddress =
      walletPublicKey !== null &&
      (current.walletPublicKey === null || normalizeAddress(walletPublicKey) !== normalizeAddress(current.walletPublicKey));

    if (isNewAddress && current.walletAddressSaves >= WALLET_SAVE_LIMIT) {
      sendWalletLimitReached(res);
      return;
    }

    if (!isChange) {
      if (isNewAddress) {
        // Counted atomically: a concurrent save can't slip past the limit.
        const { count } = await prisma.user.updateMany({
          where: { id: userId, walletAddressSaves: { lt: WALLET_SAVE_LIMIT } },
          data: { walletPublicKey, walletAddressSaves: { increment: 1 } },
        });
        if (count === 0) {
          sendWalletLimitReached(res);
          return;
        }
        const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
        res.status(200).json({ user: serializeUser(user) });
        return;
      }
      const user = await prisma.user.update({ where: { id: userId }, data: { walletPublicKey } });
      res.status(200).json({ user: serializeUser(user) });
      return;
    }

    if (confirmReset !== true) {
      res.status(409).json({
        error: "WALLET_CHANGE_NEEDS_CONFIRM",
        message: "Changing your wallet address deletes all your contacts and transactions. Confirm to continue.",
      });
      return;
    }

    const user = await prisma.$transaction(async (tx) => {
      // Same lock as the in-app payment confirm / contact back-fill: no ledger row for this
      // user is written between the wipe and ledgerResetAt being set.
      await lockKeys(tx, [ledgerLockKey(userId)]);
      // Checked again inside the transaction, before anything is deleted.
      if (await findOtherOwner(tx)) return null;
      if (isNewAddress) {
        const fresh = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { walletAddressSaves: true } });
        if (fresh.walletAddressSaves >= WALLET_SAVE_LIMIT) return "limit" as const;
      }
      await tx.transaction.deleteMany({ where: { userId } });
      await tx.contact.deleteMany({ where: { userId } });
      await tx.paymentIntent.updateMany({
        where: { senderId: userId, status: "pending" },
        data: { status: "cancelled" },
      });
      return tx.user.update({
        where: { id: userId },
        data: {
          walletPublicKey,
          ledgerResetAt: new Date(),
          ...(isNewAddress ? { walletAddressSaves: { increment: 1 } } : {}),
        },
      });
    }, LOCKED_TX_OPTIONS);

    if (user === "limit") {
      sendWalletLimitReached(res);
      return;
    }
    if (!user) {
      sendWalletAlreadyUsed(res);
      return;
    }
    res.status(200).json({ user: serializeUser(user), reset: true });
  } catch (err) {
    // Two users saving the same address at the same moment: the unique index stops the second
    // (inside the wipe transaction too, which then rolls back: nothing is deleted).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      sendWalletAlreadyUsed(res);
      return;
    }
    next(err);
  }
}

/**
 * GET /api/users/me
 * Return the signed-in user (from the session token). The frontend calls it on startup
 * to restore a session after a page reload or a Pi Wallet round-trip.
 */
export async function getMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(401).json({ error: "UNAUTHORIZED", message: "User not found" });
      return;
    }
    res.status(200).json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/users/logout
 * End the current session: delete the Session row this request authenticated with.
 * Other sessions of the same user (other devices) keep working.
 */
export async function logout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await prisma.session.deleteMany({ where: { id: req.sessionId!, userId: req.user!.id } });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/users/me/automatic-fetches
 * Counts one Automatic fetch. The Automatic Transaction screen calls it once per scan, after
 * the scan's entries are saved, and only when the scan added at least one entry (a scan that
 * adds 0 is free). Counted atomically: never past the user's limit (5 free + purchasedFetches +
 * 1 per 5 in-app payments sent + streakFetches),
 * even with two scans finishing at once. At the limit → 403 AUTOMATIC_FETCH_LIMIT. 200 { user }
 * with the new count.
 */
export async function countAutomaticFetch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    // One statement compares the two columns, so a pack bought meanwhile is counted too.
    const count = await prisma.$executeRaw`
      UPDATE "User"
      SET "automaticFetches" = "automaticFetches" + 1, "updatedAt" = NOW()
      WHERE "id" = ${userId}
        AND "automaticFetches" < ${FREE_AUTOMATIC_FETCHES} + "purchasedFetches" + "inAppPayments" / ${PAYMENTS_PER_EARNED_FETCH} + "streakFetches"`;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (count === 0) {
      sendAutomaticFetchLimitReached(res, automaticFetchLimit(user));
      return;
    }
    res.status(200).json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/users/me/fetch-packs
 * The fetch packs on sale (prices come only from the server) and the packs this user bought,
 * newest first. 200 { packs: [{ productId, amount, fetches }], purchases: [...] }.
 */
export async function getFetchPacks(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const purchases = await prisma.fetchPurchase.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.status(200).json({
      packs: FETCH_PACKS.map((p) => ({ productId: p.productId, amount: p.amount, fetches: p.fetches })),
      purchases: purchases.map(serializeFetchPurchase),
    });
  } catch (err) {
    next(err);
  }
}

const HOUR_MS = 60 * 60 * 1000;

/** "YYYY-MM-DD" (UTC) of a Date. */
function utcDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * The check-in date must be "today" somewhere on Earth right now (UTC-12 .. UTC+14). Returns the
 * month bounds of that date, or null (the caller answers 400 INVALID_CHECK_IN_DATE).
 */
function checkInMonth(localDate: string) {
  const now = Date.now();
  const earliest = utcDateString(new Date(now - 12 * HOUR_MS));
  const latest = utcDateString(new Date(now + 14 * HOUR_MS));
  if (localDate < earliest || localDate > latest) return null;
  const day = new Date(`${localDate}T00:00:00Z`);
  const year = day.getUTCFullYear();
  const monthIndex = day.getUTCMonth();
  return {
    day,
    monthStart: new Date(Date.UTC(year, monthIndex, 1)),
    nextMonthStart: new Date(Date.UTC(year, monthIndex + 1, 1)),
    daysInMonth: new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate(),
  };
}

function invalidCheckInDate(res: Response): void {
  res.status(400).json({
    error: "INVALID_CHECK_IN_DATE",
    message: "The check-in date must be today's date in your time zone.",
  });
}

/** The check-in response body: the month's calendar for localDate. */
function checkInBody(localDate: string, daysInMonth: number, days: number[], earnedNow: number, user: Parameters<typeof serializeUser>[0]) {
  const daysVisited = days.length;
  return {
    month: localDate.slice(0, 7),
    daysInMonth,
    days,
    daysVisited,
    earnedThisMonth: streakFetchesForDays(daysVisited, daysInMonth),
    earnedNow,
    nextMilestone: checkInMilestones(daysInMonth).find((m) => m > daysVisited) ?? null,
    milestones: checkInMilestones(daysInMonth),
    user: serializeUser(user),
  };
}

/**
 * GET /api/users/me/check-in?localDate=YYYY-MM-DD
 * Read-only: the calendar of localDate's month (the calendar box shows it before the user taps
 * today to check in). Same date rule and 200 shape as POST, earnedNow always 0; records nothing.
 */
export async function getCheckIn(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const localDate = String(req.query.localDate);
    const m = checkInMonth(localDate);
    if (!m) { invalidCheckInDate(res); return; }
    const [rows, user] = await Promise.all([
      prisma.checkIn.findMany({
        where: { userId, day: { gte: m.monthStart, lt: m.nextMonthStart } },
        orderBy: { day: "asc" },
        select: { day: true },
      }),
      prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    ]);
    res.status(200).json(checkInBody(localDate, m.daysInMonth, rows.map((r) => r.day.getUTCDate()), 0, user));
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/users/me/check-in  { localDate: "YYYY-MM-DD" }
 * The app calls it when the user taps today in the calendar box, with today's date in the user's own time zone. Records one
 * CheckIn per day; the distinct days visited in that calendar month earn Automatic fetches at
 * checkInMilestones(daysInMonth): 7, 14, 21, 28 and the whole month (1 each, added to
 * User.streakFetches, never expire).
 * - localDate must be "today" somewhere on Earth right now (UTC-12 .. UTC+14), else 400
 *   INVALID_CHECK_IN_DATE.
 * - A day before the user's latest check-in is not inserted (no backfilling, e.g. after a time
 *   zone change); the month's state is returned with earnedNow 0.
 * - Idempotent: the same day again returns the same state with earnedNow 0.
 * 200 { month, daysInMonth, days, daysVisited, earnedThisMonth, earnedNow, nextMilestone,
 *   milestones, user }.
 */
export async function checkIn(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const localDate: string = req.body.localDate;
    const m = checkInMonth(localDate);
    if (!m) { invalidCheckInDate(res); return; }
    const { day, monthStart, nextMonthStart, daysInMonth } = m;

    const result = await prisma.$transaction(async (tx) => {
      // Serializes check-ins of one user, so a milestone is never counted twice.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const last = await tx.checkIn.findFirst({ where: { userId }, orderBy: { day: "desc" }, select: { day: true } });
      let earnedNow = 0;
      if (!last || day >= last.day) {
        const inserted = await tx.checkIn.createMany({ data: [{ userId, day }], skipDuplicates: true });
        if (inserted.count === 1) {
          const count = await tx.checkIn.count({ where: { userId, day: { gte: monthStart, lt: nextMonthStart } } });
          earnedNow = streakFetchesForDays(count, daysInMonth) - streakFetchesForDays(count - 1, daysInMonth);
          if (earnedNow > 0) {
            await tx.user.update({ where: { id: userId }, data: { streakFetches: { increment: earnedNow } } });
          }
        }
      }
      const rows = await tx.checkIn.findMany({
        where: { userId, day: { gte: monthStart, lt: nextMonthStart } },
        orderBy: { day: "asc" },
        select: { day: true },
      });
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      return { earnedNow, days: rows.map((r) => r.day.getUTCDate()), user };
    });

    res.status(200).json(checkInBody(localDate, daysInMonth, result.days, result.earnedNow, result.user));
  } catch (err) {
    next(err);
  }
}
