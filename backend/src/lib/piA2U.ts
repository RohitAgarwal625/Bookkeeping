import PiNetwork from "pi-backend";
import * as StellarSdk from "stellar-sdk";
import { config } from "./config";
import { logger } from "./logger";

/** A2U (app-to-user) payments are off: PI_NETWORK_API_KEY or PI_APP_WALLET_SEED is missing or invalid. */
export class A2UNotConfiguredError extends Error {}

/**
 * A new pi-backend client (Pi's official Node SDK) for one A2U payment: it creates the payment
 * with the Pi API, signs the transaction with the app wallet's seed and submits it to Horizon,
 * then completes it. A new client per payment because pi-backend keeps per-instance state
 * (currentPayment). Pi API calls go to config.piPlatformApiUrl, and transactions are submitted
 * to config.piHorizonUrl (PI_NETWORK) instead of the Horizon URL pi-backend hard-codes, so the
 * API test suite can point both at its fake Pi server.
 */
export function newA2UClient(): PiNetwork {
  const apiKey = config.piApiKey.trim();
  const seed = config.piAppWalletSeed.trim();
  if (!apiKey || !seed) {
    logger.error("A2U payments need PI_NETWORK_API_KEY and PI_APP_WALLET_SEED (the app wallet's secret seed)");
    throw new A2UNotConfiguredError("Refunds are not available right now");
  }
  let pi: PiNetwork;
  try {
    pi = new PiNetwork(apiKey, seed, { baseUrl: config.piPlatformApiUrl });
  } catch (err) {
    // Never log the seed itself, only that it was rejected.
    logger.error({ reason: err instanceof Error ? err.message : String(err) }, "PI_APP_WALLET_SEED is not a valid wallet seed");
    throw new A2UNotConfiguredError("Refunds are not available right now");
  }
  const internals = pi as unknown as {
    getHorizonClient: (network: string) => StellarSdk.Server;
    NETWORK_PASSPHRASE: string;
  };
  internals.getHorizonClient = (network: string) => {
    // The payment's network ("Pi Testnet" / "Pi Network") is the Stellar network passphrase.
    internals.NETWORK_PASSPHRASE = network;
    return new StellarSdk.Server(config.piHorizonUrl, { allowHttp: config.piHorizonUrl.startsWith("http://") });
  };
  return pi;
}

/**
 * True when Horizon answered and refused the transaction (it was not applied, so it is safe to
 * give up on it). False when we don't know (timeout, network error, no answer): the transaction
 * may still land, so the payment must not be paid again yet.
 */
export function isDefinitiveSubmitRejection(err: unknown): boolean {
  if (err instanceof StellarSdk.BadResponseError || (err instanceof Error && err.name === "BadResponseError")) return true;
  // stellar-sdk passes axios errors through: a 4xx answer means Horizon refused the transaction
  // (e.g. tx_insufficient_balance). A 5xx (504 timeout included) may still be applied.
  const status = (err as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === "number" && status >= 400 && status < 500;
}

/**
 * True when pi-backend refused to sign because PI_APP_WALLET_SEED is not the seed of the app
 * wallet Pi sends A2U payments from (the payment's from_address). It throws before building or
 * submitting anything, so nothing was sent; it is a configuration error, not a network one.
 */
export function isWrongAppWalletSeed(err: unknown): boolean {
  return err instanceof Error && /private seed of your app wallet/i.test(err.message);
}

/** A Stellar transaction built by pi-backend is valid for 180 s; after that it can never land. */
export const A2U_TX_VALID_MS = 180 * 1000;

/**
 * What to log about a failed A2U step: the error's message, Pi's or Horizon's HTTP status and
 * answer body (Pi's error_message, Horizon's result_codes). Never the request (its headers hold
 * the API key) or anything else from the error object.
 */
export function describeA2UError(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { message: String(err) };
  const e = err as Error & { code?: unknown; response?: { status?: unknown; data?: unknown } };
  return {
    name: e.name,
    message: e.message,
    code: e.code,
    status: e.response?.status,
    data: e.response?.data,
  };
}
