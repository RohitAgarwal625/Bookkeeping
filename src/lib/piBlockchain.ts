/**
 * Pi Network Blockchain (Horizon) Integration Service
 *
 * Interacts with Pi Network's Stellar-based Horizon nodes to query:
 * - Account payments and transaction history (/accounts/{account_id}/payments)
 * - One network only (PI_NETWORK below): Testnet https://api.testnet.minepi.com
 *   (or Mainnet https://api.mainnet.minepi.com when VITE_PI_NETWORK=mainnet)
 * - Backend proxy fallback: /api/pi/blockchain/payments/:address
 */

import { Transaction } from "../types";
import { API_URL } from "./api";

export interface PiHorizonPaymentRecord {
  id: string;
  paging_token: string;
  successful?: boolean;
  type: string; // "payment" | "create_account" | "account_merge"
  created_at: string; // ISO 8601 string, e.g. "2026-08-28T16:45:00Z"
  transaction_hash: string;
  asset_type?: string;
  from?: string;
  to?: string;
  amount?: string;
  funder?: string;
  account?: string;
  starting_balance?: string;
  into?: string;
}

export interface PiBlockchainScanResult {
  success: boolean;
  network: "mainnet" | "testnet" | "none";
  totalScanned: number;
  transactions: Transaction[];
  error?: string;
  walletAddress: string;
}

export interface ScanOptions {
  walletAddress: string;
  contactName: string;
  fromDate?: string; // "YYYY-MM-DD"
  toDate?: string;   // "YYYY-MM-DD"
  userWalletAddress?: string;
  limit?: number;
}

/**
 * Normalizes Pi wallet address:
 * - Trims whitespace
 */
export function normalizePiAddress(address: string): string {
  if (!address) return "";
  return address.trim();
}

/** Removes spaces/line breaks and upper-cases a pasted wallet address. */
export function cleanWalletInput(address: string): string {
  return (address || "").replace(/\s+/g, "").toUpperCase();
}

/** True for a Pi (Stellar) public wallet address: "G" + 55 base32 characters. */
export function isPiPublicKey(address: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(address);
}

/**
 * Does this address have an account on the app's Pi network (PI_NETWORK)?
 * Only PI_NETWORK counts. With { reportOtherNetwork: true }, an address missing on PI_NETWORK
 * is also looked up on the other network, and "otherNetwork" is returned if it exists only there,
 * so callers can say so. "unknown" when the Pi blockchain couldn't be reached, so callers can decide.
 */
export async function checkPiAccountExists(
  address: string,
  options?: { reportOtherNetwork?: boolean }
): Promise<"exists" | "missing" | "otherNetwork" | "unknown"> {
  const onAppNetwork = await checkPiAccountOn(PI_HORIZON_URL, address);
  if (onAppNetwork !== "missing" || !options?.reportOtherNetwork) return onAppNetwork;
  const otherUrl = `https://api.${PI_OTHER_NETWORK}.minepi.com`;
  return (await checkPiAccountOn(otherUrl, address)) === "exists" ? "otherNetwork" : "missing";
}

/**
 * Live Pi balance of a wallet on the app's network (Horizon GET /accounts/{address}, native
 * asset), as Horizon's decimal string. "missing": no such account on this network;
 * "unknown": the network couldn't be reached.
 */
export async function fetchPiBalance(
  address: string
): Promise<{ status: "ok"; balance: string } | { status: "missing" | "unknown" }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${PI_HORIZON_URL}/accounts/${encodeURIComponent(address.trim())}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (res.status === 404 || res.status === 400) return { status: "missing" };
    if (!res.ok) return { status: "unknown" };
    const body = (await res.json()) as { balances?: { asset_type?: string; balance?: string }[] };
    const native = body.balances?.find((b) => b.asset_type === "native");
    return native?.balance ? { status: "ok", balance: native.balance } : { status: "unknown" };
  } catch {
    return { status: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}

/** GET {horizonUrl}/accounts/{address} on one Pi network. */
async function checkPiAccountOn(
  horizonUrl: string,
  address: string
): Promise<"exists" | "missing" | "unknown"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${horizonUrl}/accounts/${encodeURIComponent(address)}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (res.ok) return "exists";
    if (res.status === 404 || res.status === 400) return "missing";
    return "unknown";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Converts ISO 8601 string (e.g. "2026-08-28T16:45:00Z") to "YYYY-MM-DD HH:MM"
 */
export function formatPiTimestamp(isoString: string): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  } catch {
    return isoString;
  }
}

/**
 * Fetch raw records from a Horizon URL with timeout
 */
async function fetchHorizonWithTimeout(
  url: string,
  timeoutMs = 7000
): Promise<{ ok: boolean; status: number; records: PiHorizonPaymentRecord[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { ok: false, status: res.status, records: [] };
    }

    const data = (await res.json()) as {
      _embedded?: { records?: PiHorizonPaymentRecord[] };
    };

    return {
      ok: true,
      status: res.status,
      records: data._embedded?.records || [],
    };
  } catch {
    clearTimeout(timer);
    return { ok: false, status: 0, records: [] };
  }
}

/**
 * The Pi network this app reads from. Testnet only for now.
 * To move to mainnet later, set VITE_PI_NETWORK=mainnet (no code change needed);
 * the backend proxy has the matching PI_NETWORK setting.
 */
export const PI_NETWORK: "mainnet" | "testnet" =
  (import.meta as { env?: { VITE_PI_NETWORK?: string } }).env?.VITE_PI_NETWORK === "mainnet"
    ? "mainnet"
    : "testnet";
const PI_HORIZON_URL = `https://api.${PI_NETWORK}.minepi.com`;
/** The Pi network the app does not use (only for "this address is on the other network" messages). */
export const PI_OTHER_NETWORK: "mainnet" | "testnet" = PI_NETWORK === "mainnet" ? "testnet" : "mainnet";

/** Horizon returns at most 200 records per page. */
const PAGE_SIZE = 200;
/** Safety cap: 50 pages x 200 = 10,000 payments per scan. */
const MAX_PAGES = 50;

/**
 * Reads every page of an account's payments, newest first, following the
 * paging_token cursor, until a page goes past `fromDate` or there are no more.
 * Tries Horizon directly; if that can't be reached (network/CORS), uses the backend proxy.
 */
async function fetchAllPayments(
  address: string,
  fromDate?: string
): Promise<{ found: boolean; records: PiHorizonPaymentRecord[]; truncated: boolean }> {
  const encoded = encodeURIComponent(address);
  const directUrl = (cursor: string) =>
    `${PI_HORIZON_URL}/accounts/${encoded}/payments?limit=${PAGE_SIZE}&order=desc${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  const proxyUrl = (cursor: string) =>
    `${API_URL}/api/pi/blockchain/payments/${encoded}?limit=${PAGE_SIZE}&order=desc${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;

  // Pick the source with the first page: direct Horizon, else the backend proxy.
  let pageUrl = directUrl;
  let page = await fetchHorizonWithTimeout(directUrl(""));
  if (!page.ok && page.status === 0) {
    pageUrl = proxyUrl;
    page = await fetchProxyPage(proxyUrl(""));
  }
  if (!page.ok) {
    // 404 = this address has no account on this network.
    return { found: false, records: [], truncated: false };
  }

  const records: PiHorizonPaymentRecord[] = [];
  for (let pageNo = 1; ; pageNo++) {
    records.push(...page.records);
    const last = page.records[page.records.length - 1];
    const reachedStart =
      !!fromDate && !!last && (last.created_at || "").slice(0, 10) < fromDate;
    if (page.records.length < PAGE_SIZE || reachedStart) {
      return { found: true, records, truncated: false };
    }
    if (pageNo >= MAX_PAGES) {
      console.warn(`[Pi] Scan stopped after ${MAX_PAGES} pages; older payments were not read.`);
      return { found: true, records, truncated: true };
    }
    page = pageUrl === directUrl
      ? await fetchHorizonWithTimeout(directUrl(last.paging_token))
      : await fetchProxyPage(proxyUrl(last.paging_token));
    if (!page.ok) {
      throw new Error("Pi blockchain stopped responding part-way through the scan. Please try again.");
    }
  }
}

/** One page from the backend Horizon proxy (same shape as a direct Horizon page). */
async function fetchProxyPage(
  url: string
): Promise<{ ok: boolean; status: number; records: PiHorizonPaymentRecord[] }> {
  try {
    const res = await fetch(url);
    if (!res.ok) return { ok: false, status: res.status, records: [] };
    const data = (await res.json()) as { records?: PiHorizonPaymentRecord[] };
    return { ok: true, status: res.status, records: data.records || [] };
  } catch {
    return { ok: false, status: 0, records: [] };
  }
}

/**
 * Fetches a wallet's payments from the Pi blockchain (PI_NETWORK only) within the date range.
 */
export async function fetchPiBlockchainTransactions(
  options: ScanOptions
): Promise<PiBlockchainScanResult> {
  const { walletAddress, contactName, fromDate, toDate, userWalletAddress } = options;
  const cleanAddress = normalizePiAddress(walletAddress);

  if (!cleanAddress) {
    return {
      success: false,
      network: "none",
      totalScanned: 0,
      transactions: [],
      error: "No wallet address provided for this contact.",
      walletAddress: cleanAddress,
    };
  }

  // Only payments between the user's own wallet and this contact belong in the user's khata.
  // Without the user's address we can't tell which payments those are, so don't scan.
  const myAddress = normalizePiAddress(userWalletAddress || "");
  if (!myAddress) {
    return {
      success: false,
      network: "none",
      totalScanned: 0,
      transactions: [],
      error: "Add your own Pi wallet address in Settings → Profile first.",
      walletAddress: cleanAddress,
    };
  }

  const activeNetwork = PI_NETWORK;
  const { found, records } = await fetchAllPayments(cleanAddress, fromDate);

  if (records.length === 0) {
    return {
      success: true,
      network: found ? activeNetwork : "none",
      totalScanned: 0,
      transactions: [],
      error: !found
        ? `No account found on Pi ${activeNetwork} with this public key. Please verify the wallet address.`
        : `No transactions found on Pi ${activeNetwork} for this wallet address.`,
      walletAddress: cleanAddress,
    };
  }

  // 4. Keep only Pi transfers between YOUR wallet and the contact's wallet, inside the dates:
  //    contact -> you = credit (you received), you -> contact = debit (you paid).
  //    Payments between the contact and anyone else are skipped.
  const contactKey = cleanAddress.toUpperCase();
  const myKey = myAddress.toUpperCase();
  const mappedTransactions: Transaction[] = [];

  for (const rec of records) {
    const rawDate = (rec.created_at || "").slice(0, 10); // "YYYY-MM-DD"
    if (fromDate && rawDate && rawDate < fromDate) continue;
    if (toDate && rawDate && rawDate > toDate) continue;

    // Only Pi itself: other tokens on the Pi chain have asset_type other than "native".
    // (create_account records have no asset_type and always move Pi.)
    if (rec.asset_type && rec.asset_type !== "native") continue;

    const rawAmount = rec.amount || rec.starting_balance || "0";
    const numAmount = parseFloat(rawAmount);
    if (isNaN(numAmount) || numAmount <= 0) continue;

    // payment: from -> to.  create_account: funder -> account.
    const sender = (rec.from || rec.funder || "").trim().toUpperCase();
    const recipient = (rec.to || rec.account || "").trim().toUpperCase();

    let txType: "credit" | "debit";
    let desc: string;
    if (sender === contactKey && recipient === myKey) {
      txType = "credit";
      desc = `Auto Sync: Pi received from ${contactName}`;
    } else if (sender === myKey && recipient === contactKey) {
      txType = "debit";
      desc = `Auto Sync: Pi sent to ${contactName}`;
    } else {
      continue; // the contact paid, or was paid by, someone else
    }

    const txId = rec.transaction_hash
      ? `pi-${rec.transaction_hash.slice(0, 12)}-${rec.id}`
      : `pi-${rec.id}`;

    mappedTransactions.push({
      id: txId,
      description: desc, // no hash in the note; chainPaymentId/id keep it unique
      amount: numAmount,
      type: txType,
      timestamp: formatPiTimestamp(rec.created_at),
      isNew: true,
      chainPaymentId: rec.id,
      chainTimestamp: rec.created_at,
      chainTxHash: rec.transaction_hash || undefined,
    });
  }

  return {
    success: true,
    network: activeNetwork,
    totalScanned: records.length,
    transactions: mappedTransactions,
    error: mappedTransactions.length === 0
      ? `No Pi payments between your wallet and ${contactName} on Pi ${activeNetwork} in these dates.`
      : undefined,
    walletAddress: cleanAddress,
  };
}

// ─── Single-transaction lookup (Manual entry verification) ───────────────────

export interface PiTransactionTransfer {
  from: string;
  to: string;
  /** Exact Horizon amount string, e.g. "1.2500000" (never parsed to a float here). */
  amount: string;
}

export type PiTransactionLookup =
  | {
      status: "found";
      hash: string;
      successful: boolean;
      createdAt: string; // ISO 8601 (UTC)
      memo: string;
      transfers: PiTransactionTransfer[];
    }
  | { status: "not_found" }
  | { status: "error"; message: string };

/** Fetches a Horizon JSON document with a timeout. status 0 = network/CORS/timeout. */
async function fetchHorizonJson<T>(
  url: string,
  signal?: AbortSignal,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Looks up one transaction by hash on Pi Horizon (PI_NETWORK) and returns its
 * Pi (native) transfers: payments (from -> to) and create_account (funder -> account).
 */
export async function lookupPiTransaction(hash: string, signal?: AbortSignal): Promise<PiTransactionLookup> {
  const clean = (hash || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) return { status: "not_found" };

  const base = `${PI_HORIZON_URL}/transactions/${encodeURIComponent(clean)}`;
  const [txRes, payRes] = await Promise.all([
    fetchHorizonJson<{ hash: string; successful?: boolean; created_at: string; memo?: string; memo_type?: string }>(base, signal),
    fetchHorizonJson<{ _embedded?: { records?: PiHorizonPaymentRecord[] } }>(`${base}/payments?limit=200`, signal),
  ]);

  if (txRes.status === 404 || payRes.status === 404) return { status: "not_found" };
  if (!txRes.ok || !payRes.ok || !txRes.data) {
    return { status: "error", message: "Pi blockchain could not be reached. Please try again." };
  }

  const transfers: PiTransactionTransfer[] = [];
  for (const rec of payRes.data?._embedded?.records || []) {
    if (rec.asset_type && rec.asset_type !== "native") continue;
    const from = (rec.from || rec.funder || "").trim();
    const to = (rec.to || rec.account || "").trim();
    const amount = (rec.amount || rec.starting_balance || "").trim();
    if (!from || !to || !/^\d+(\.\d+)?$/.test(amount)) continue;
    transfers.push({ from, to, amount });
  }

  const tx = txRes.data;
  return {
    status: "found",
    hash: clean,
    successful: tx.successful !== false,
    createdAt: tx.created_at,
    memo: tx.memo_type === "text" && typeof tx.memo === "string" ? tx.memo : "",
    transfers,
  };
}

/** "1.2500000" -> "1.25", "10.0000000" -> "10" (string-only, no float rounding). */
export function trimPiAmount(amount: string): string {
  const s = (amount || "").trim();
  if (!s.includes(".")) return s;
  return s.replace(/0+$/, "").replace(/\.$/, "");
}
