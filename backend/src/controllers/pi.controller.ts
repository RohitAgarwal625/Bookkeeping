import type { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { config } from "../lib/config";
import {
  piClient,
  PiApiError,
  PREMIUM_PRODUCT,
  fetchPackOf,
  type PiPaymentResponse,
} from "../lib/piClient";
import type { FetchPack } from "../lib/limits";

/**
 * Record completed Pi payment as a transaction in the local database.
 * Uses paymentId as the idempotencyKey to ensure idempotency.
 *
 * The owner is taken from payment.user_uid, which comes from the Pi Platform
 * API (server-to-server), not from the client. Backend login stores the
 * App Studio uid in User.piWalletAddress, so that is the column to match.
 */
/**
 * The Pi payment as returned to the browser, without the payer's Pi uid (user_uid).
 * The uid is the login id (PROGRESS §9 #2), so it must not reach other callers.
 */
function publicPayment(payment: PiPaymentResponse): Omit<PiPaymentResponse, "user_uid"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { user_uid, ...rest } = payment;
  return rest;
}

async function recordCompletedPayment(
  payment: PiPaymentResponse,
  txid: string
): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { piWalletAddress: payment.user_uid },
    });
    const resolvedUserId = user?.id;

    if (!resolvedUserId) {
      logger.warn(
        { paymentId: payment.identifier, txid },
        "Could not associate payment with local user; skipping DB record"
      );
      return;
    }

    // Idempotent upsert of the payer's own pi_network row for this payment.
    const existing = await prisma.transaction.findFirst({
      where: { userId: resolvedUserId, source: "pi_network", piPaymentId: payment.identifier },
    });

    if (existing) {
      await prisma.transaction.update({
        where: { id: existing.id },
        data: {
          status: "completed",
          // Keep a stored txHash; never overwrite it with a caller's txid.
          ...(existing.txHash ? {} : { txHash: txid }),
        },
      });
      logger.info({ txId: existing.id }, "Updated existing transaction to completed");
      return;
    }

    // idempotencyKey is unique across all rows. If another row (e.g. another
    // user's manual entry) already uses the payment id as its key, leave that
    // row alone and store this payment under a namespaced key.
    const keyTaken = await prisma.transaction.findUnique({
      where: { idempotencyKey: payment.identifier },
    });
    if (keyTaken) {
      logger.error(
        { paymentId: payment.identifier, otherTxId: keyTaken.id },
        "Payment id collides with another transaction's idempotencyKey; using a namespaced key"
      );
    }

    await prisma.transaction.create({
      data: {
        description: `${PREMIUM_PRODUCT.productName} (Pi Network Payment)`,
        amount: new Prisma.Decimal(payment.amount),
        type: "debit",
        source: "pi_network",
        txHash: txid,
        piPaymentId: payment.identifier,
        idempotencyKey: keyTaken ? `pi_payment:${payment.identifier}` : payment.identifier,
        status: "completed",
        userId: resolvedUserId,
      },
    });

    logger.info(
      { paymentId: payment.identifier, txid, userId: resolvedUserId },
      "Recorded completed Pi transaction in database"
    );
  } catch (err) {
    logger.error({ err, paymentId: payment.identifier }, "Failed to record payment transaction in DB");
  }
}

/**
 * Record a fetch pack payment: one FetchPurchase row and the pack's fetches added to the
 * payer's User.purchasedFetches, in one DB transaction. The payer is payment.user_uid (from
 * the Pi API, like the Premium row). Idempotent: piPaymentId is unique, so completing the same
 * payment again (or the incomplete-payment path racing it) adds nothing. Not a ledger entry.
 * Throws on a DB failure, so the caller gets an error and can call /complete again (Pi answers
 * an already completed payment again, so the retry records it).
 */
async function recordFetchPurchase(payment: PiPaymentResponse, pack: FetchPack, txid: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { piWalletAddress: payment.user_uid },
    select: { id: true },
  });
  if (!user) {
    logger.warn({ paymentId: payment.identifier, txid }, "Fetch pack payer has no local user; nothing recorded");
    return;
  }
  try {
    await prisma.$transaction([
      prisma.fetchPurchase.create({
        data: {
          userId: user.id,
          piPaymentId: payment.identifier,
          productId: pack.productId,
          amount: new Prisma.Decimal(pack.amount),
          fetches: pack.fetches,
          txHash: txid,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { purchasedFetches: { increment: pack.fetches } },
      }),
    ]);
    logger.info({ paymentId: payment.identifier, userId: user.id, fetches: pack.fetches }, "Recorded fetch pack purchase");
  } catch (err) {
    // Already recorded (a repeated completion): nothing more to add.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }
}

/** Record a completed payment: a fetch pack purchase, or the Premium ledger row. */
async function recordPayment(payment: PiPaymentResponse, txid: string): Promise<void> {
  const pack = fetchPackOf(payment);
  if (pack) {
    await recordFetchPurchase(payment, pack, txid);
    return;
  }
  await recordCompletedPayment(payment, txid);
}

/**
 * POST /api/pi/approve (or /api/pi/approve-payment)
 * Handles onReadyForServerApproval callback from frontend Pi SDK.
 * Server calls POST https://api.minepi.com/v2/payments/:id/approve with Authorization: Key <PI_NETWORK_API_KEY>
 */
export async function approvePaymentHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { paymentId } = req.body as { paymentId?: string };

    if (!paymentId || typeof paymentId !== "string") {
      res.status(400).json({
        error: "MISSING_PAYMENT_ID",
        message: "Field 'paymentId' is required in request body",
      });
      return;
    }

    logger.info({ paymentId }, "Handling onReadyForServerApproval request");
    const payment = await piClient.approvePayment(paymentId);

    res.status(200).json({
      success: true,
      payment: publicPayment(payment),
    });
  } catch (err: unknown) {
    if (err instanceof PiApiError) {
      res.status(err.status).json({
        error: err.code,
        message: err.message,
        details: err.details,
      });
      return;
    }
    next(err);
  }
}

/**
 * POST /api/pi/complete (or /api/pi/complete-payment)
 * Handles onReadyForServerCompletion callback from frontend Pi SDK.
 * Server calls POST https://api.minepi.com/v2/payments/:id/complete with Authorization: Key <PI_NETWORK_API_KEY>
 */
export async function completePaymentHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { paymentId, txid } = req.body as {
      paymentId?: string;
      txid?: string;
    };

    if (!paymentId || typeof paymentId !== "string") {
      res.status(400).json({
        error: "MISSING_PAYMENT_ID",
        message: "Field 'paymentId' is required in request body",
      });
      return;
    }

    if (!txid || typeof txid !== "string") {
      res.status(400).json({
        error: "MISSING_TXID",
        message: "Field 'txid' is required in request body",
      });
      return;
    }

    logger.info({ paymentId, txid }, "Handling onReadyForServerCompletion request");
    const payment = await piClient.completePayment(paymentId, txid);

    // Save in database
    await recordPayment(payment, payment.transaction?.txid ?? txid);

    res.status(200).json({
      success: true,
      payment: publicPayment(payment),
    });
  } catch (err: unknown) {
    if (err instanceof PiApiError) {
      res.status(err.status).json({
        error: err.code,
        message: err.message,
        details: err.details,
      });
      return;
    }
    next(err);
  }
}

/**
 * POST /api/pi/incomplete-payment
 * Resolves incomplete payments found by onIncompletePaymentFound callback.
 */
export async function incompletePaymentHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { paymentId, txid } = req.body as {
      paymentId?: string;
      txid?: string;
    };

    if (!paymentId || typeof paymentId !== "string") {
      res.status(400).json({
        error: "MISSING_PAYMENT_ID",
        message: "Field 'paymentId' is required",
      });
      return;
    }

    logger.info({ paymentId, txid }, "Resolving incomplete payment from client");
    const currentPayment = await piClient.getPayment(paymentId);

    let payment = currentPayment;

    // Step 1: If not yet approved by developer, approve it
    if (!payment.status?.developer_approved && !payment.status?.cancelled) {
      payment = await piClient.approvePayment(paymentId);
    }

    // Step 2: If blockchain txid exists and not yet completed by developer, complete it
    // Prefer the txid Pi recorded over the (unauthenticated) caller's.
    const activeTxid = payment.transaction?.txid ?? txid;
    if (activeTxid && !payment.status?.developer_completed && !payment.status?.cancelled) {
      payment = await piClient.completePayment(paymentId, activeTxid);
      await recordPayment(payment, payment.transaction?.txid ?? activeTxid);
    }

    res.status(200).json({
      success: true,
      payment: publicPayment(payment),
    });
  } catch (err: unknown) {
    if (err instanceof PiApiError) {
      res.status(err.status).json({
        error: err.code,
        message: err.message,
        details: err.details,
      });
      return;
    }
    next(err);
  }
}

/**
 * GET /api/pi/payment/:id
 * Fetches status of a specific payment from Pi Platform API.
 */
export async function getPaymentStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const paymentId = req.params.id;
    const payment = await piClient.getPayment(paymentId);
    // Only the payer may read a payment (login stores the Pi uid in piWalletAddress).
    if (payment.user_uid !== req.user!.piWalletAddress) {
      res.status(404).json({ error: "PAYMENT_NOT_FOUND", message: "Payment not found" });
      return;
    }
    res.status(200).json({ payment: publicPayment(payment) });
  } catch (err: unknown) {
    if (err instanceof PiApiError) {
      res.status(err.status).json({
        error: err.code,
        message: err.message,
      });
      return;
    }
    next(err);
  }
}

/**
 * GET /api/pi/premium-status
 * Checks if the current user or app has unlocked Premium Bookkeeping.
 */
export async function getPremiumStatusHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;

    // Check if this user has a completed transaction for the product
    const premiumTx = await prisma.transaction.findFirst({
      where: {
        userId,
        source: "pi_network",
        status: "completed",
        amount: new Prisma.Decimal(PREMIUM_PRODUCT.amount),
      },
    });

    res.status(200).json({
      isPremium: Boolean(premiumTx),
      product: PREMIUM_PRODUCT,
      transaction: premiumTx
        ? {
            id: premiumTx.id,
            piPaymentId: premiumTx.piPaymentId,
            txHash: premiumTx.txHash,
            timestamp: premiumTx.timestamp,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/pi/blockchain/payments/:address
 * Proxies one page of an account's payments from Pi Horizon on config.piNetwork
 * (testnet by default). Pass ?cursor=<paging_token> for the next page.
 */
export async function getBlockchainPaymentsHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const address = req.params.address?.trim();
    if (!address) {
      res.status(400).json({ error: "VALIDATION_ERROR", message: "Pi wallet address is required" });
      return;
    }

    // limit (1-200) and order (asc|desc) are validated by blockchainPaymentsSchema.
    const query = req.query as { limit?: number; order?: "asc" | "desc"; cursor?: string };
    const limit = query.limit ?? 50;
    const order = query.order ?? "desc";
    const cursor = query.cursor ?? "";

    // Only the configured network (config.piNetwork, testnet by default).
    const network = config.piNetwork;
    const url = `${config.piHorizonUrl}/accounts/${encodeURIComponent(address)}/payments?limit=${limit}&order=${order}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const horizonRes: globalThis.Response | null = await fetch(url).catch(() => null);

    if (!horizonRes || !horizonRes.ok) {
      // 404: no account on this network. 400: Horizon rejected the address (our query
      // params are already validated). Anything else, or no answer: Horizon failed.
      const upstream = horizonRes?.status ?? 0;
      const [status, error, message] =
        upstream === 404
          ? [404, "ACCOUNT_NOT_FOUND", `No account found for this address on Pi ${network}`]
          : upstream === 400
            ? [400, "INVALID_ADDRESS", "Pi blockchain rejected this wallet address"]
            : [502, "HORIZON_ERROR", "Pi blockchain could not be reached. Please try again."];
      res.status(status).json({ error, message, network, records: [] });
      return;
    }

    const data = (await horizonRes.json()) as { _embedded?: { records?: unknown[] } };
    const records = data._embedded?.records || [];

    res.status(200).json({
      network,
      records,
    });
  } catch (err) {
    next(err);
  }
}

