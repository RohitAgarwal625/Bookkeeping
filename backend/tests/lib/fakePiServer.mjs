// Minimal fake of the Pi Platform API (https://api.minepi.com) used by lib/piClient.ts:
//   GET  /v2/payments/:id
//   POST /v2/payments/:id/approve
//   POST /v2/payments/:id/complete   { txid }
//   GET  /v2/me                      (user token: `Authorization: Bearer <accessToken>`)
//   GET  /accounts/:address/payments (fake Horizon for PI_HORIZON_URL; see the handler and addHorizonPayment)
//   POST /v2/payments                { payment: { amount, memo, metadata, uid } }  (A2U create)
//   POST /v2/payments/:id/cancel
//   Horizon for A2U submits: GET /, GET /accounts/:address, GET /fee_stats, POST /transactions
// Payment routes require `Authorization: Key <apiKey>`, like the real API.
import http from "node:http";
import StellarSdk from "stellar-sdk";
import { TEST_APP_KEYPAIR } from "./backend.mjs";

export function startFakePi({ port, apiKey }) {
  const payments = new Map();
  const requests = []; // raw request URLs, for path/encoding assertions
  const userTokens = new Map(); // accessToken -> { uid, username }
  // paymentId -> failure mode for /v2/payments/<id>[/approve|/complete]:
  //   "hang" (never answers), "unauthorized" (401), "500json", "500html", "200html"
  const failures = new Map();
  const hung = []; // responses held open by "hang", ended on stop()
  // Fake Horizon payments per account address (addHorizonPayment). Addresses with records here
  // are served from this list; all others keep the prefix rules below.
  const horizonPayments = new Map();
  let horizonOpId = 900000000000;
  // A2U: payments the app created, transactions submitted to the fake Horizon, failure switches.
  let a2uSeq = 0;
  const userWallets = new Map(); // Pi uid -> that user's (fake) wallet address
  const horizonTxs = []; // { hash, memo, amount, destination, source }
  const a2u = {
    createFails: false,
    // POST /v2/payments answers 401 missing_scope (the user never allowed the wallet_address scope).
    createMissingScope: false,
    // Created A2U payments come from another wallet than the app's seed (wrong PI_APP_WALLET_SEED).
    wrongAppWallet: false,
    // POST /transactions: null (accept), "reject" (400, not applied), "drop" (no answer, not
    // applied), "dropAfterApply" (applied and linked to the payment, then no answer)
    submitMode: null,
  };

  /**
   * Register a Horizon payment record on `address`'s payments list (in-app payment tests).
   * Fills id/paging_token/type/asset_type/created_at/transaction_hash defaults; returns the record.
   */
  function addHorizonPayment(address, record = {}) {
    const id = record.id ?? String(++horizonOpId);
    const rec = {
      id,
      paging_token: id,
      type: "payment",
      asset_type: "native",
      transaction_successful: true,
      created_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      transaction_hash: id.padStart(64, "a").slice(-64),
      ...record,
    };
    if (!horizonPayments.has(address)) horizonPayments.set(address, []);
    horizonPayments.get(address).push(rec);
    return rec;
  }

  /** Make every Pi call for this payment id fail in the given way (see `failures`). */
  function setFailure(id, mode) {
    if (mode) failures.set(id, mode);
    else failures.delete(id);
  }

  /** Register a Pi user accessToken that GET /v2/me will accept. */
  function addUserToken(accessToken, uid, username) {
    userTokens.set(accessToken, { uid, username });
  }

  /** Register a payment the fake API will return. */
  function addPayment(id, userUid, { amount = 1, productId = "premium_bookkeeping" } = {}) {
    const payment = {
      identifier: id,
      user_uid: userUid,
      amount,
      memo: "Unlock Premium Bookkeeping Plan",
      metadata: { productId },
      to_address: "GAPPWALLET0000000000000000000000000000000000000000000000",
      created_at: new Date().toISOString(),
      network: "Pi Testnet",
      status: {
        developer_approved: false,
        transaction_verified: false,
        developer_completed: false,
        cancelled: false,
        user_cancelled: false,
      },
      transaction: null,
    };
    payments.set(id, payment);
    return payment;
  }

  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      requests.push(req.url);
      const send = (status, obj) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (req.url === "/v2/me") {
        const auth = req.headers.authorization ?? "";
        const tok = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        // Special tokens for failure tests: "tok_hang" never answers, "tok_200html" answers 200 with HTML.
        if (tok === "tok_hang") return hung.push(res);
        if (tok === "tok_200html") {
          res.writeHead(200, { "Content-Type": "text/html" });
          return res.end("<html><body>proxy</body></html>");
        }
        const me = tok ? userTokens.get(tok) : undefined;
        return me ? send(200, { ...me, credentials: { scopes: ["username", "payments"] } }) : send(401, { error: "invalid_token" });
      }
      // Fake Horizon for A2U submits (stellar-sdk): server root, the app account, fees, transactions.
      if (req.method === "GET" && req.url === "/") return send(200, {});
      if (req.method === "GET" && req.url.startsWith("/fee_stats")) return send(200, { last_ledger_base_fee: "100" });
      const acct = req.url.match(/^\/accounts\/([^/?]+)\/?(?:\?|$)/);
      if (req.method === "GET" && acct) {
        const id = decodeURIComponent(acct[1]);
        if (id !== TEST_APP_KEYPAIR.publicKey()) return send(404, { status: 404, title: "Resource Missing" });
        return send(200, {
          id, account_id: id, sequence: "1000", subentry_count: 0, balances: [{ asset_type: "native", balance: "1000.0000000" }],
          thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 }, flags: {}, signers: [], data: {},
        });
      }
      if (req.method === "POST" && req.url.startsWith("/transactions")) {
        const xdr = new URLSearchParams(raw).get("tx");
        const tx = StellarSdk.TransactionBuilder.fromXDR(xdr, "Pi Testnet");
        const op = tx.operations[0];
        const hash = tx.hash().toString("hex");
        if (a2u.submitMode === "reject") {
          return send(400, { type: "transaction_failed", title: "Transaction Failed", status: 400, extras: { result_codes: { transaction: "tx_insufficient_balance" } } });
        }
        if (a2u.submitMode === "drop") return res.destroy();
        horizonTxs.push({ hash, memo: String(tx.memo.value), amount: op.amount, destination: op.destination, source: tx.source });
        const linked = payments.get(String(tx.memo.value));
        if (linked) linked.transaction = { txid: hash, verified: true, _link: "" };
        if (a2u.submitMode === "dropAfterApply") return res.destroy();
        return send(200, { id: hash, hash, successful: true });
      }
      // Fake Horizon (PI_HORIZON_URL): GET /accounts/:address/payments. The address prefix picks the answer:
      // GNOTFOUND -> 404, GBAD -> 400, GDOWN -> 500, anything else -> 200 with one record.
      const h = req.url.match(/^\/accounts\/([^/?]+)\/payments(?:\?|$)/);
      if (h) {
        const addr = decodeURIComponent(h[1]);
        if (horizonPayments.has(addr)) {
          const q = new URL(req.url, "http://x").searchParams;
          const desc = q.get("order") !== "asc";
          const limit = Number(q.get("limit") ?? 10);
          const cursor = q.get("cursor");
          let list = [...horizonPayments.get(addr)].sort((a, b) => {
            const x = BigInt(a.paging_token), y = BigInt(b.paging_token);
            return x === y ? 0 : (x < y) === desc ? 1 : -1;
          });
          if (cursor) list = list.filter((r) => (desc ? BigInt(r.paging_token) < BigInt(cursor) : BigInt(r.paging_token) > BigInt(cursor)));
          return send(200, { _embedded: { records: list.slice(0, limit) } });
        }
        if (addr.startsWith("GNOTFOUND")) return send(404, { status: 404, title: "Resource Missing" });
        if (addr.startsWith("GBAD")) return send(400, { status: 400, title: "Bad Request" });
        if (addr.startsWith("GDOWN")) return send(500, { status: 500, title: "Internal Server Error" });
        return send(200, { _embedded: { records: [{ id: "1", paging_token: "1", type: "payment" }] } });
      }
      const failId = req.url.match(/^\/v2\/payments\/([^/]+)/)?.[1];
      const mode = failId ? failures.get(decodeURIComponent(failId)) : undefined;
      if (mode === "hang") return hung.push(res);
      if (mode === "unauthorized") return send(401, { error: "unauthorized" });
      if (mode === "500json") return send(500, { error: "internal_error", error_message: "payments-db shard 7 timeout (10.0.3.12:5432)", trace_id: "pi-internal-abc123" });
      if (mode === "500html" || mode === "200html") {
        res.writeHead(mode === "500html" ? 500 : 200, { "Content-Type": "text/html" });
        return res.end("<html><body>nginx/1.18.0 upstream payments-svc 10.0.3.12</body></html>");
      }
      if (req.headers.authorization !== `Key ${apiKey}`) return send(401, { error: "unauthorized" });

      // A2U: the app creates a payment to a user.
      if (req.method === "POST" && req.url === "/v2/payments") {
        if (a2u.createFails) return send(500, { error: "internal_error" });
        if (a2u.createMissingScope) {
          return send(401, { error: "missing_scope", error_message: 'User hasn\'t authorized "wallet_address" scope for you to access the public key.' });
        }
        const { payment: args } = JSON.parse(raw || "{}");
        if (!userWallets.has(args.uid)) userWallets.set(args.uid, StellarSdk.Keypair.random().publicKey());
        const id = `a2u_${++a2uSeq}`;
        const created = {
          identifier: id, user_uid: args.uid, amount: args.amount, memo: args.memo, metadata: args.metadata,
          from_address: a2u.wrongAppWallet ? StellarSdk.Keypair.random().publicKey() : TEST_APP_KEYPAIR.publicKey(),
          to_address: userWallets.get(args.uid),
          direction: "app_to_user", created_at: new Date().toISOString(), network: "Pi Testnet",
          status: { developer_approved: true, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false },
          transaction: null,
        };
        payments.set(id, created);
        return send(200, created);
      }
      const m = req.url.match(/^\/v2\/payments\/([^/]+)(?:\/(approve|complete|cancel))?$/);
      if (!m) return send(404, { error: "not_found" });
      const payment = payments.get(decodeURIComponent(m[1]));
      if (!payment) return send(404, { error_message: "payment not found" });

      if (m[2] === "approve") payment.status.developer_approved = true;
      if (m[2] === "cancel") payment.status.cancelled = true;
      if (m[2] === "complete") {
        const { txid } = JSON.parse(raw || "{}");
        payment.status.developer_completed = true;
        payment.status.transaction_verified = true;
        payment.transaction = { txid, verified: true, _link: "" };
      }
      send(200, payment);
    });
  });

  return new Promise((resolve) =>
    server.listen(port, () =>
      resolve({
        url: `http://localhost:${port}`,
        addPayment,
        addUserToken,
        a2u,
        horizonTxs,
        userWallets,
        addHorizonPayment,
        setFailure,
        payments,
        requests,
        stop: () => {
          for (const r of hung.splice(0)) r.destroy();
          server.close();
        },
      })
    )
  );
}
