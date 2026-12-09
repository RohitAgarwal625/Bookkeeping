import type { Request, Response, NextFunction } from "express";
import type { FetchPurchase } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { automaticFetchLimit } from "../lib/limits";
import { serializeFetchPurchase, serializeUser } from "../lib/serializers";
import { A2U_TX_VALID_MS, A2UNotConfiguredError, describeA2UError, isDefinitiveSubmitRejection, isWrongAppWalletSeed, newA2UClient } from "../lib/piA2U";

/**
 * Purchases whose refund is running in this process right now. A second request for the same
 * purchase (a double tap) is answered "in progress" instead of racing the first one. The DB
 * state below is what makes a refund safe across restarts; this only stops parallel runs
 * (the backend runs as a single Railway instance).
 */
const running = new Set<string>();

const inProgress = (res: Response, message: string) =>
  res.status(409).json({ error: "REFUND_IN_PROGRESS", message });

/**
 * POST /api/users/me/fetch-purchases/:id/refund
 * Refund a fetch pack with an A2U (app-to-user) Pi payment, only while all of the pack's fetches
 * are still unused. Steps, each saved before the next, so a retry continues where it stopped:
 *  1. Reserve (one DB transaction, user row locked): check the pack is the caller's, not refunded,
 *     and that the user has at least that many fetches left; take the fetches back and mark
 *     the purchase "pending".
 *  2. Create the A2U payment with the Pi API (failure: nothing was sent, the fetches come back).
 *  3. Sign and submit the transaction from the app wallet. Horizon refused it: nothing was sent,
 *     the payment is cancelled and the fetches come back. No answer (timeout): it may still
 *     land, so the purchase stays pending and is only submitted again once that transaction
 *     can no longer land (180 s validity + 60 s margin) and Pi has linked none.
 *  4. Complete the payment with the Pi API, then mark the purchase "refunded".
 * 200 { purchase, user }. 404 PURCHASE_NOT_FOUND, 409 ALREADY_REFUNDED / FETCHES_USED /
 * REFUND_IN_PROGRESS, 403 PI_WALLET_SCOPE_REQUIRED (no wallet_address scope; fetches restored),
 * 502 REFUND_FAILED (fetches restored), 503 REFUNDS_UNAVAILABLE (A2U not configured, or the app wallet
 * seed doesn't match the payment's from_address: payment cancelled, fetches restored).
 */
export async function refundFetchPurchase(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = req.user!.id;
  const purchaseId = req.params.id;
  if (running.has(purchaseId)) {
    inProgress(res, "Your refund is already being processed.");
    return;
  }
  running.add(purchaseId);
  try {
    let pi;
    try {
      pi = newA2UClient();
    } catch (err) {
      if (err instanceof A2UNotConfiguredError) {
        res.status(503).json({ error: "REFUNDS_UNAVAILABLE", message: "Refunds are not available right now." });
        return;
      }
      throw err;
    }

    // 1. Reserve (or resume a pending refund).
    const reserved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const purchase = await tx.fetchPurchase.findFirst({ where: { id: purchaseId, userId } });
      if (!purchase) return { error: "PURCHASE_NOT_FOUND" as const };
      if (purchase.refundStatus === "refunded") return { error: "ALREADY_REFUNDED" as const };
      if (purchase.refundStatus === "pending") return { purchase };
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (automaticFetchLimit(user) - user.automaticFetches < purchase.fetches) {
        return { error: "FETCHES_USED" as const };
      }
      await tx.user.update({ where: { id: userId }, data: { purchasedFetches: { decrement: purchase.fetches } } });
      return {
        purchase: await tx.fetchPurchase.update({ where: { id: purchase.id }, data: { refundStatus: "pending" } }),
      };
    });
    if ("error" in reserved) {
      const [status, message] =
        reserved.error === "PURCHASE_NOT_FOUND"
          ? [404, "Purchase not found."]
          : reserved.error === "ALREADY_REFUNDED"
            ? [409, "This purchase was already refunded."]
            : [409, "Some of this pack's fetches are already used, so it can't be refunded."];
      res.status(status).json({ error: reserved.error, message });
      return;
    }
    let purchase: FetchPurchase = reserved.purchase;

    // Nothing was sent: give the fetches back and clear the refund, so the user can try again.
    // `answer` overrides the default 502 REFUND_FAILED reply.
    const release = async (
      reason: string,
      err?: unknown,
      answer: { status: number; error: string; message: string } = {
        status: 502,
        error: "REFUND_FAILED",
        message: "The refund could not be sent. Your fetches are back; please try again later.",
      }
    ) => {
      logger.error(
        { failure: err === undefined ? undefined : describeA2UError(err), purchaseId, paymentId: purchase.refundPaymentId },
        `Fetch pack refund failed: ${reason}`
      );
      await prisma.$transaction([
        prisma.fetchPurchase.update({
          where: { id: purchase.id },
          data: { refundStatus: null, refundPaymentId: null, refundTxid: null, refundSubmitAt: null },
        }),
        prisma.user.update({ where: { id: userId }, data: { purchasedFetches: { increment: purchase.fetches } } }),
      ]);
      res.status(answer.status).json({ error: answer.error, message: answer.message });
    };

    // 2. Create the A2U payment.
    if (!purchase.refundPaymentId) {
      let paymentId: string;
      try {
        paymentId = await pi.createPayment({
          amount: Number(purchase.amount.toString()),
          memo: `Refund: ${purchase.fetches} Automatic fetches`,
          metadata: { refundOf: purchase.id, productId: purchase.productId },
          // The Pi uid (login stores it in piWalletAddress); Pi sends to this user's wallet.
          uid: req.user!.piWalletAddress,
        });
      } catch (err) {
        // Pi sends A2U payments only to users who allowed the app the "wallet_address" scope
        // (401 missing_scope otherwise). The app asks for it before refunding; if the user said no,
        // tell them what to allow instead of a generic failure.
        const piError = (err as { response?: { status?: unknown; data?: { error?: unknown } } } | null)?.response;
        if (piError?.status === 401 && piError.data?.error === "missing_scope") {
          await release("the user hasn't allowed the wallet_address scope", err, {
            status: 403,
            error: "PI_WALLET_SCOPE_REQUIRED",
            message: "To get the refund, allow Bookkeeping to use your Pi wallet address when Pi asks, then try again. Your fetches are back.",
          });
          return;
        }
        await release("could not create the A2U payment", err);
        return;
      }
      purchase = await prisma.fetchPurchase.update({ where: { id: purchase.id }, data: { refundPaymentId: paymentId } });
    }
    const paymentId = purchase.refundPaymentId!;

    // 3. Sign and submit, unless Pi already has the transaction.
    const payment = await pi.getPayment(paymentId);
    if (payment.status.cancelled || payment.status.user_cancelled) {
      await release("the A2U payment was cancelled");
      return;
    }
    let txid = payment.transaction?.txid ?? purchase.refundTxid;
    if (!txid) {
      if (purchase.refundSubmitAt && Date.now() - purchase.refundSubmitAt.getTime() < A2U_TX_VALID_MS + 60_000) {
        inProgress(res, "Your refund is being sent. Please check again in a few minutes.");
        return;
      }
      purchase = await prisma.fetchPurchase.update({ where: { id: purchase.id }, data: { refundSubmitAt: new Date() } });
      try {
        txid = await pi.submitPayment(paymentId);
      } catch (err) {
        // PI_APP_WALLET_SEED isn't the app wallet's seed: nothing was signed or sent. Cancel the
        // A2U payment (Pi allows only one ongoing A2U payment per user) and give the fetches back.
        if (isWrongAppWalletSeed(err)) {
          await pi.cancelPayment(paymentId).catch((cancelErr: unknown) =>
            logger.error({ failure: describeA2UError(cancelErr), paymentId }, "Could not cancel the unsigned A2U payment")
          );
          await release("PI_APP_WALLET_SEED is not the seed of the app wallet (payment from_address)", err, {
            status: 503,
            error: "REFUNDS_UNAVAILABLE",
            message: "Refunds are not available right now. Your fetches are back; please try again later.",
          });
          return;
        }
        if (isDefinitiveSubmitRejection(err)) {
          await pi.cancelPayment(paymentId).catch((cancelErr: unknown) =>
            logger.error({ failure: describeA2UError(cancelErr), paymentId }, "Could not cancel the refused A2U payment")
          );
          await release("Horizon refused the transaction", err);
          return;
        }
        logger.error({ failure: describeA2UError(err), purchaseId, paymentId }, "A2U submit got no clear answer; the refund stays pending");
        inProgress(res, "Your refund is being sent. Please check again in a few minutes.");
        return;
      }
    }
    if (purchase.refundTxid !== txid) {
      purchase = await prisma.fetchPurchase.update({ where: { id: purchase.id }, data: { refundTxid: txid } });
    }

    // 4. Complete.
    if (!payment.status.developer_completed) {
      try {
        await pi.completePayment(paymentId, txid);
      } catch (err) {
        logger.error({ failure: describeA2UError(err), purchaseId, paymentId, txid }, "A2U complete failed; the refund stays pending");
        inProgress(res, "Your refund was sent and is being confirmed. Please check again in a few minutes.");
        return;
      }
    }
    purchase = await prisma.fetchPurchase.update({
      where: { id: purchase.id },
      data: { refundStatus: "refunded", refundedAt: new Date() },
    });
    logger.info({ purchaseId, paymentId, txid, userId }, "Fetch pack refunded (A2U)");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    res.status(200).json({ purchase: serializeFetchPurchase(purchase), user: serializeUser(user) });
  } catch (err) {
    next(err);
  } finally {
    running.delete(purchaseId);
  }
}
