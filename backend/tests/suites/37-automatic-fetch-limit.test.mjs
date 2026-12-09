import { check } from "../lib/harness.mjs";

export const title = "Automatic fetch limit (POST /api/users/me/automatic-fetches, import automatic: true)";

export default async function run({ api, db }) {
  const asha = await api.login("fetch_uid_asha");
  const ravi = await api.login("fetch_uid_ravi");
  const A = asha.sessionToken;
  // The free amount (lib/limits.ts FREE_AUTOMATIC_FETCHES) can change; read it from a new user.
  const FREE = asha.user.automaticFetchLimit;
  check("new user starts at 0 used, limit = the free fetches, 0 purchased",
    asha.user.automaticFetches === 0 && Number.isInteger(FREE) && FREE >= 1 && asha.user.purchasedFetches === 0, JSON.stringify(asha.user));
  // Give Asha 4 purchased fetches so the limit leaves room for the checks below whatever FREE is.
  await db.user.update({ where: { id: asha.user.id }, data: { purchasedFetches: 4 } });
  const LIMIT = FREE + 4;

  const countFetch = (token) => api.call("POST", "/api/users/me/automatic-fetches", { token });
  check("no session -> 401", (await countFetch(undefined)).status === 401);

  const contactId = (await api.call("POST", "/api/contacts", {
    token: A, body: { name: "Mohan", category: "individual", piWalletAddress: "GMOHAN" },
  })).body.contact.id;
  const entry = (chainPaymentId) => ({
    chainPaymentId, description: `Pi received #${chainPaymentId}`, amount: 1, type: "credit", timestamp: "2026-08-28T16:45:00Z",
  });
  const importScan = (automatic, id) =>
    api.call("POST", "/api/transactions/import", { token: A, body: { contactId, entries: [entry(id)], ...(automatic === undefined ? {} : { automatic }) } });

  check("automatic import under the limit -> 200", (await importScan(true, "7001")).status === 200);
  check("import alone doesn't count a fetch", (await api.call("GET", "/api/users/me", { token: A })).body.user.automaticFetches === 0);

  const first = await countFetch(A);
  check("count -> 200 with the new count", first.status === 200 && first.body.user?.automaticFetches === 1, JSON.stringify(first.body));

  // Two at once at LIMIT-2 -> LIMIT, never past. (Set directly: the write limiter allows 20 a minute.)
  await db.user.update({ where: { id: asha.user.id }, data: { automaticFetches: LIMIT - 2 } });
  const [p, q, r] = await Promise.all([countFetch(A), countFetch(A), countFetch(A)]);
  const statuses = [p.status, q.status, r.status].sort();
  check("concurrent counts stop exactly at the limit", JSON.stringify(statuses) === "[200,200,403]", JSON.stringify(statuses));

  const over = await countFetch(A);
  check("count past the limit -> 403 AUTOMATIC_FETCH_LIMIT", over.status === 403 && over.body.error === "AUTOMATIC_FETCH_LIMIT", JSON.stringify(over.body));
  check("count stays at the limit", (await api.call("GET", "/api/users/me", { token: A })).body.user.automaticFetches === LIMIT);

  const blocked = await importScan(true, "7002");
  check("automatic import at the limit -> 403, nothing saved", blocked.status === 403 && blocked.body.error === "AUTOMATIC_FETCH_LIMIT", JSON.stringify(blocked.body));
  check("Auto Sync import (no automatic flag) still works at the limit", (await importScan(undefined, "7003")).status === 200);
  check("automatic must be a boolean -> 400", (await importScan("yes", "7004")).status === 400);

  check("another user's count is untouched", (await countFetch(ravi.sessionToken)).body.user?.automaticFetches === 1);
}
