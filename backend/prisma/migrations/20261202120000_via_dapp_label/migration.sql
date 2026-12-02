-- Rename the in-app payment labels: "Paid via app to X" -> "Paid via dApp to X",
-- "Received via app from X" -> "Received via dApp from X".
-- Data-only change (no schema.prisma change).
UPDATE "Transaction" SET "description" = regexp_replace("description", '^Paid via app to ', 'Paid via dApp to ') WHERE "description" LIKE 'Paid via app to %';
UPDATE "Transaction" SET "description" = regexp_replace("description", '^Received via app from ', 'Received via dApp from ') WHERE "description" LIKE 'Received via app from %';
