// Free Automatic fetches earned with in-app payments: 1 per 5 confirmed payments the user sent.
import { randomBytes } from "node:crypto";
import { check } from "../lib/harness.mjs";

export const title = "Earned fetches: 1 free Automatic fetch per 5 in-app payments sent";

/** A random, valid Pi (Stellar) public key: version byte 6<<3 + 32 bytes + CRC16-XModem, base32. */
function newAddress() {
  const bytes = [6 << 3, ...randomBytes(32)];
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  bytes.push(crc & 0xff, crc >> 8);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

const hash = () => randomBytes(32).toString("hex");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

export default async function run({ api, db, pi }) {
  const call = api.call;
  async function user(name) {
    const s = await api.login(`earn40_${name}_${Date.now()}`);
    const u = { token: s.sessionToken, id: s.user.id, address: newAddress(), login: s.user };
    await call("PUT", "/api/users/me/wallet", { token: u.token, body: { walletPublicKey: u.address } });
    return u;
  }
  const me = async (u) => (await call("GET", "/api/users/me", { token: u.token })).body.user;
  const payOnce = async (from, to, n) => {
    const intent = (await call("POST", "/api/payments/intents", { token: from.token, body: { receiverAddress: to.address, amount: 1 } })).body.intent;
    pi.addHorizonPayment(from.address, {
      from: from.address, to: to.address, amount: "1.0000000", transaction_hash: hash(),
      created_at: iso(Date.now() + 1000 * (n + 1)),
    });
    return (await call("POST", `/api/payments/intents/${encodeURIComponent(intent.id)}/check`, { token: from.token })).body.intent;
  };

  const sam = await user("sam");
  const tia = await user("tia");
  check("free Automatic fetches are 5", sam.login.automaticFetchLimit === 5 && sam.login.purchasedFetches === 0, JSON.stringify(sam.login));
  check("new user: 0 in-app payments, 5 to the next earned fetch",
    sam.login.inAppPayments === 0 && sam.login.paymentsToNextFetch === 5, JSON.stringify(sam.login));

  for (let i = 0; i < 4; i++) await payOnce(sam, tia, i);
  let u = await me(sam);
  check("4 payments sent: limit still 5, 1 payment away", u.inAppPayments === 4 && u.automaticFetchLimit === 5 && u.paymentsToNextFetch === 1, JSON.stringify(u));
  const last = await payOnce(sam, tia, 4);
  check("5th payment confirmed", last?.status === "confirmed", JSON.stringify(last));
  u = await me(sam);
  check("5 payments sent: +1 earned fetch (limit 6), 5 away again", u.inAppPayments === 5 && u.automaticFetchLimit === 6 && u.paymentsToNextFetch === 5, JSON.stringify(u));
  const t = await me(tia);
  check("receiving payments earns nothing", t.inAppPayments === 0 && t.automaticFetchLimit === 5, JSON.stringify(t));

  // Checking a confirmed intent again doesn't count it twice.
  const again = await call("POST", `/api/payments/intents/${encodeURIComponent(last.id)}/check`, { token: sam.token });
  check("re-checking a confirmed intent doesn't count it again", again.status === 200 && (await me(sam)).inAppPayments === 5);

  // The earned fetch can be used: the 6th count passes, the 7th hits the limit.
  await db.user.update({ where: { id: sam.id }, data: { automaticFetches: 5 } });
  const countFetch = () => call("POST", "/api/users/me/automatic-fetches", { token: sam.token });
  const sixth = await countFetch();
  check("earned fetch can be used (6th fetch -> 200)", sixth.status === 200 && sixth.body.user.automaticFetches === 6, JSON.stringify(sixth.body));
  const seventh = await countFetch();
  check("past free + earned -> 403 AUTOMATIC_FETCH_LIMIT", seventh.status === 403 && seventh.body.error === "AUTOMATIC_FETCH_LIMIT", JSON.stringify(seventh.body));
}
