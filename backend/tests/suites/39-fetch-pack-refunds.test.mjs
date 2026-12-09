import { check } from "../lib/harness.mjs";
import { TEST_APP_KEYPAIR } from "../lib/backend.mjs";

export const title = "Fetch pack refunds (A2U): POST /api/users/me/fetch-purchases/:id/refund";

let seq = 0;

export default async function run({ api, db, pi }) {
  const me = async (token) => (await api.call("GET", "/api/users/me", { token })).body.user;
  const purchases = async (token) => (await api.call("GET", "/api/users/me/fetch-packs", { token })).body.purchases;
  const refund = (token, id) => api.call("POST", `/api/users/me/fetch-purchases/${id}/refund`, { token });

  /** Buy a pack for `uid` through the U2A flow; returns the FetchPurchase id. */
  async function buy(token, uid, productId, amount) {
    const paymentId = `refund_buy_${++seq}`;
    pi.addPayment(paymentId, uid, { amount, productId });
    await api.call("POST", "/api/pi/approve", { token, body: { paymentId } });
    await api.call("POST", "/api/pi/complete", { token, body: { paymentId, txid: `tx_${paymentId}` } });
    return (await db.fetchPurchase.findUnique({ where: { piPaymentId: paymentId } })).id;
  }
  const txsFor = (paymentId) => pi.horizonTxs.filter((t) => t.memo === paymentId);

  const ana = await api.login("refund_uid_ana");
  const A = ana.sessionToken;
  const bo = await api.login("refund_uid_bo");
  const B = bo.sessionToken;

  // Happy path: 2 π pack (25 fetches) refunded in full.
  const p1 = await buy(A, "refund_uid_ana", "fetch_pack_25", 2);
  check("a new purchase is not refunded", (await purchases(A))[0]?.refundStatus === null);
  check("no session -> 401", (await refund(undefined, p1)).status === 401);
  check("someone else's purchase -> 404", (await refund(B, p1)).status === 404);

  const ok = await refund(A, p1);
  check("refund -> 200, purchase refunded, fetches taken back",
    ok.status === 200 && ok.body.purchase.refundStatus === "refunded" && ok.body.purchase.refundedAt &&
      ok.body.user.purchasedFetches === 0,
    JSON.stringify(ok.body));
  const row = await db.fetchPurchase.findUnique({ where: { id: p1 } });
  const a2uPay = pi.payments.get(row.refundPaymentId);
  check("A2U payment created for the buyer's Pi uid, same amount, refund memo",
    a2uPay?.user_uid === "refund_uid_ana" && a2uPay.amount === 2 && /^Refund: 25 Automatic fetches$/.test(a2uPay.memo) &&
      a2uPay.metadata.refundOf === p1,
    JSON.stringify(a2uPay));
  const [tx] = txsFor(row.refundPaymentId);
  check("one transaction from the app wallet to the user's wallet, 2 π, memo = payment id",
    txsFor(row.refundPaymentId).length === 1 && tx.source === TEST_APP_KEYPAIR.publicKey() &&
      tx.destination === pi.userWallets.get("refund_uid_ana") && Number(tx.amount) === 2,
    JSON.stringify(tx));
  check("A2U payment completed with that transaction, saved on the purchase",
    a2uPay.status.developer_completed === true && a2uPay.transaction?.txid === tx.hash && row.refundTxid === tx.hash);
  check("refunded purchase listed as refunded", (await purchases(A))[0]?.refundStatus === "refunded");
  check("refund again -> 409 ALREADY_REFUNDED", (await refund(A, p1)).body?.error === "ALREADY_REFUNDED");
  check("a refund is not a ledger entry", (await db.transaction.count({ where: { userId: ana.user.id } })) === 0);

  // Fetches already used: refused, nothing changes.
  const p2 = await buy(A, "refund_uid_ana", "fetch_pack_10", 1);
  const user = await me(A);
  await db.user.update({ where: { id: ana.user.id }, data: { automaticFetches: user.automaticFetchLimit - 9 } }); // 9 left < 10
  const used = await refund(A, p2);
  check("pack with used fetches -> 409 FETCHES_USED", used.status === 409 && used.body.error === "FETCHES_USED", JSON.stringify(used.body));
  check("FETCHES_USED changes nothing",
    (await me(A)).purchasedFetches === 10 && (await db.fetchPurchase.findUnique({ where: { id: p2 } })).refundStatus === null);
  await db.user.update({ where: { id: ana.user.id }, data: { automaticFetches: 0 } });

  // The user never allowed the "wallet_address" scope: Pi refuses the A2U payment (401 missing_scope).
  pi.a2u.createMissingScope = true;
  const noScope = await refund(A, p2);
  pi.a2u.createMissingScope = false;
  check("missing wallet_address scope -> 403 PI_WALLET_SCOPE_REQUIRED, fetches restored, not pending",
    noScope.status === 403 && noScope.body.error === "PI_WALLET_SCOPE_REQUIRED" && (await me(A)).purchasedFetches === 10 &&
      (await db.fetchPurchase.findUnique({ where: { id: p2 } })).refundStatus === null,
    JSON.stringify(noScope.body));

  // PI_APP_WALLET_SEED isn't the app wallet's seed: pi-backend refuses to sign. Nothing sent:
  // the A2U payment is cancelled (it would block the next one) and the fetches come back.
  pi.a2u.wrongAppWallet = true;
  const wrongSeed = await refund(A, p2);
  pi.a2u.wrongAppWallet = false;
  const wrongRow = await db.fetchPurchase.findUnique({ where: { id: p2 } });
  const lastA2U = [...pi.payments.values()].filter((x) => x.direction === "app_to_user").at(-1);
  check("wrong app wallet seed -> 503 REFUNDS_UNAVAILABLE, payment cancelled, fetches restored, not pending",
    wrongSeed.status === 503 && wrongSeed.body.error === "REFUNDS_UNAVAILABLE" && (await me(A)).purchasedFetches === 10 &&
      wrongRow.refundStatus === null && lastA2U?.status.cancelled === true,
    JSON.stringify(wrongSeed.body));

  // Pi API can't create the payment: nothing sent, fetches back.
  pi.a2u.createFails = true;
  const noCreate = await refund(A, p2);
  pi.a2u.createFails = false;
  check("create fails -> 502 REFUND_FAILED, fetches restored, not pending",
    noCreate.status === 502 && noCreate.body.error === "REFUND_FAILED" && (await me(A)).purchasedFetches === 10 &&
      (await db.fetchPurchase.findUnique({ where: { id: p2 } })).refundStatus === null,
    JSON.stringify(noCreate.body));

  // Horizon refuses the transaction: payment cancelled, fetches back; a retry then works.
  pi.a2u.submitMode = "reject";
  const rejected = await refund(A, p2);
  pi.a2u.submitMode = null;
  const cancelledPay = [...pi.payments.values()].filter((p) => p.metadata?.refundOf === p2).at(-1);
  check("Horizon refuses -> 502 REFUND_FAILED, A2U payment cancelled, fetches restored",
    rejected.status === 502 && rejected.body.error === "REFUND_FAILED" && cancelledPay?.status.cancelled === true &&
      (await me(A)).purchasedFetches === 10 && (await db.fetchPurchase.findUnique({ where: { id: p2 } })).refundPaymentId === null,
    JSON.stringify(rejected.body));
  const retry = await refund(A, p2);
  check("retry after a refused submit -> 200 refunded", retry.status === 200 && retry.body.purchase.refundStatus === "refunded", JSON.stringify(retry.body));

  // No answer from Horizon: stays pending, never paid twice.
  const p3 = await buy(B, "refund_uid_bo", "fetch_pack_50", 3);
  pi.a2u.submitMode = "drop";
  const dropped = await refund(B, p3);
  pi.a2u.submitMode = null;
  let r3 = await db.fetchPurchase.findUnique({ where: { id: p3 } });
  check("no answer -> 409 REFUND_IN_PROGRESS, pending, fetches held back",
    dropped.status === 409 && dropped.body.error === "REFUND_IN_PROGRESS" && r3.refundStatus === "pending" &&
      (await me(B)).purchasedFetches === 0,
    JSON.stringify(dropped.body));
  const soon = await refund(B, p3);
  check("retry within the transaction's validity -> 409, nothing submitted again",
    soon.body?.error === "REFUND_IN_PROGRESS" && txsFor(r3.refundPaymentId).length === 0);
  await db.fetchPurchase.update({ where: { id: p3 }, data: { refundSubmitAt: new Date(Date.now() - 5 * 60 * 1000) } });
  const later = await refund(B, p3);
  check("retry after it expired -> submitted once, 200 refunded",
    later.status === 200 && later.body.purchase.refundStatus === "refunded" && txsFor(r3.refundPaymentId).length === 1,
    JSON.stringify(later.body));

  // The transaction landed but the answer was lost: the retry completes it without paying again.
  const p4 = await buy(B, "refund_uid_bo", "fetch_pack_10", 1);
  pi.a2u.submitMode = "dropAfterApply";
  const lost = await refund(B, p4);
  pi.a2u.submitMode = null;
  const r4 = await db.fetchPurchase.findUnique({ where: { id: p4 } });
  check("landed but no answer -> 409 pending", lost.body?.error === "REFUND_IN_PROGRESS" && r4.refundStatus === "pending");
  const resumed = await refund(B, p4);
  check("retry finds Pi's linked transaction -> 200, still one transaction",
    resumed.status === 200 && resumed.body.purchase.refundStatus === "refunded" && txsFor(r4.refundPaymentId).length === 1,
    JSON.stringify(resumed.body));

  // Double tap: one refund, one "in progress", one transaction.
  const cy = await api.login("refund_uid_cy");
  const p5 = await buy(cy.sessionToken, "refund_uid_cy", "fetch_pack_75", 4);
  const [x, y] = await Promise.all([refund(cy.sessionToken, p5), refund(cy.sessionToken, p5)]);
  const statuses = [x.status, y.status].sort().join(",");
  const r5 = await db.fetchPurchase.findUnique({ where: { id: p5 } });
  check("two refunds at once -> one 200, one 409, one transaction",
    statuses === "200,409" && r5.refundStatus === "refunded" && txsFor(r5.refundPaymentId).length === 1 &&
      (await me(cy.sessionToken)).purchasedFetches === 0,
    statuses);
}
