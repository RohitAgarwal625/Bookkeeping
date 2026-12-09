import { check } from "../lib/harness.mjs";

export const title = "Fetch packs bought with Pi (U2A): /api/users/me/fetch-packs, approve/complete, limit";

const PACKS = [
  ["fetch_pack_10", 1, 10],
  ["fetch_pack_25", 2, 25],
  ["fetch_pack_50", 3, 50],
  ["fetch_pack_75", 4, 75],
  ["fetch_pack_100", 5, 100],
];

export default async function run({ api, db, pi }) {
  const meera = await api.login("pack_uid_meera");
  const other = await api.login("pack_uid_other");
  const M = meera.sessionToken;
  const O = other.sessionToken;
  const FREE = meera.user.automaticFetchLimit;
  const me = async (token) => (await api.call("GET", "/api/users/me", { token })).body.user;

  // Packs come from the server.
  check("fetch-packs without token -> 401", (await api.call("GET", "/api/users/me/fetch-packs")).status === 401);
  const list = await api.call("GET", "/api/users/me/fetch-packs", { token: M });
  check("fetch-packs -> 200 with the 5 packs (1π-10, 2π-25, 3π-50, 4π-75, 5π-100) and no purchases",
    list.status === 200 &&
      JSON.stringify(list.body.packs.map((p) => [p.productId, p.amount, p.fetches])) === JSON.stringify(PACKS) &&
      Array.isArray(list.body.purchases) && list.body.purchases.length === 0,
    JSON.stringify(list.body));

  // Wrong amount for a pack is refused before approval.
  pi.addPayment("pack_wrong_amount", "pack_uid_meera", { amount: 1, productId: "fetch_pack_25" });
  const wrong = await api.call("POST", "/api/pi/approve", { token: M, body: { paymentId: "pack_wrong_amount" } });
  check("pack with the wrong amount -> 400 INVALID_PAYMENT_AMOUNT, not approved",
    wrong.status === 400 && wrong.body.error === "INVALID_PAYMENT_AMOUNT" && !pi.payments.get("pack_wrong_amount").status.developer_approved,
    JSON.stringify(wrong.body));

  // Happy path: 2 Pi -> 25 fetches.
  const txCountBefore = await db.transaction.count({ where: { userId: meera.user.id } });
  pi.addPayment("pack_ok", "pack_uid_meera", { amount: 2, productId: "fetch_pack_25" });
  check("approve pack -> 200", (await api.call("POST", "/api/pi/approve", { token: M, body: { paymentId: "pack_ok" } })).status === 200);
  const done = await api.call("POST", "/api/pi/complete", { token: M, body: { paymentId: "pack_ok", txid: "tx_pack_ok" } });
  check("complete pack -> 200", done.status === 200, JSON.stringify(done.body));
  let u = await me(M);
  check("25 fetches added: purchasedFetches 25, limit = free + 25",
    u.purchasedFetches === 25 && u.automaticFetchLimit === FREE + 25, JSON.stringify(u));
  check("a pack purchase is not a ledger entry (no transaction row)",
    (await db.transaction.count({ where: { userId: meera.user.id } })) === txCountBefore);

  // Completing again (or the incomplete path) adds nothing more.
  await api.call("POST", "/api/pi/complete", { token: M, body: { paymentId: "pack_ok", txid: "tx_pack_ok" } });
  await api.call("POST", "/api/pi/incomplete-payment", { body: { paymentId: "pack_ok" } });
  u = await me(M);
  check("repeated completion doesn't add fetches twice", u.purchasedFetches === 25, JSON.stringify(u));
  check("one purchase row for the payment", (await db.fetchPurchase.count({ where: { piPaymentId: "pack_ok" } })) === 1);

  // Purchase list.
  const after = await api.call("GET", "/api/users/me/fetch-packs", { token: M });
  const p = after.body.purchases?.[0];
  check("purchase listed: 2π, 25 fetches, txHash, date",
    after.body.purchases.length === 1 && p.amount === 2 && p.fetches === 25 && p.productId === "fetch_pack_25" &&
      p.txHash === "tx_pack_ok" && !Number.isNaN(Date.parse(p.createdAt)),
    JSON.stringify(after.body.purchases));
  check("another user sees no purchases and keeps the free limit",
    (await api.call("GET", "/api/users/me/fetch-packs", { token: O })).body.purchases.length === 0 &&
      (await me(O)).automaticFetchLimit === FREE);

  // Credited to the payer (payment.user_uid), even when another user calls /complete.
  pi.addPayment("pack_for_other", "pack_uid_other", { amount: 1, productId: "fetch_pack_10" });
  await api.call("POST", "/api/pi/approve", { token: M, body: { paymentId: "pack_for_other" } });
  await api.call("POST", "/api/pi/complete", { token: M, body: { paymentId: "pack_for_other", txid: "tx_other" } });
  check("pack credited to its payer, not the caller",
    (await me(O)).purchasedFetches === 10 && (await me(M)).purchasedFetches === 25);

  // Incomplete pack payment found at sign-in (no session) is recorded too.
  pi.addPayment("pack_stuck", "pack_uid_meera", { amount: 5, productId: "fetch_pack_100" });
  pi.payments.get("pack_stuck").transaction = { txid: "tx_pack_stuck", verified: true, _link: "" };
  const inc = await api.call("POST", "/api/pi/incomplete-payment", { body: { paymentId: "pack_stuck" } });
  check("incomplete pack payment -> completed and 100 fetches added",
    inc.status === 200 && (await me(M)).purchasedFetches === 125, JSON.stringify(inc.body));

  // Purchased fetches raise the limit: use them all, then the next count is refused.
  const limit = (await me(M)).automaticFetchLimit;
  await db.user.update({ where: { id: meera.user.id }, data: { automaticFetches: limit - 1 } });
  check("last fetch within the bought limit -> 200",
    (await api.call("POST", "/api/users/me/automatic-fetches", { token: M })).status === 200);
  const over = await api.call("POST", "/api/users/me/automatic-fetches", { token: M });
  check("past free + bought -> 403 with the full limit in the message",
    over.status === 403 && over.body.error === "AUTOMATIC_FETCH_LIMIT" && over.body.message.includes(String(limit)),
    JSON.stringify(over.body));

  // Premium payments still work as before (a 1 π payment without a pack productId).
  pi.addPayment("premium_still", "pack_uid_other");
  await api.call("POST", "/api/pi/approve", { token: O, body: { paymentId: "premium_still" } });
  await api.call("POST", "/api/pi/complete", { token: O, body: { paymentId: "premium_still", txid: "tx_prem" } });
  check("premium payment still recorded as its ledger row",
    (await db.transaction.count({ where: { piPaymentId: "premium_still" } })) === 1 && (await me(O)).purchasedFetches === 10);
}
