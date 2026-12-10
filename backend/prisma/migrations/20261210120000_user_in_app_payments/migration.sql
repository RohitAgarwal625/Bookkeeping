-- Confirmed in-app payments each user sent; every 5 earn 1 free Automatic fetch.
ALTER TABLE "User" ADD COLUMN "inAppPayments" INTEGER NOT NULL DEFAULT 0;

-- Count the in-app payments already confirmed.
UPDATE "User" u
SET "inAppPayments" = c.n
FROM (
  SELECT "senderId", COUNT(*)::int AS n
  FROM "PaymentIntent"
  WHERE "status" = 'confirmed'
  GROUP BY "senderId"
) c
WHERE c."senderId" = u."id";
