import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  transport:
    process.env.NODE_ENV === "development"
      ? { target: "pino-pretty", options: { colorize: true } }
      : undefined,
  // Never log sensitive values.
  redact: {
    paths: [
      "req.headers.authorization",
      'req.headers["x-wallet-address"]',
      "sessionToken",
      "token",
      // body-parser errors carry the raw request text (could hold an accessToken).
      "err.body",
      // Axios errors (pi-backend, stellar-sdk) carry the request config and objects, whose
      // headers hold "Authorization: Key <PI_NETWORK_API_KEY>". Never log them.
      "err.config",
      "err.request",
      "err.response.config",
      "err.response.request",
      "err.response.headers",
    ],
    remove: true,
  },
});
