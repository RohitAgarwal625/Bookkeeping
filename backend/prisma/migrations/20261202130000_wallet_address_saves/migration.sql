-- AlterTable
ALTER TABLE "User" ADD COLUMN     "walletAddressSaves" INTEGER NOT NULL DEFAULT 0;

-- Users who already saved a wallet address have used their first save (one change left).
UPDATE "User" SET "walletAddressSaves" = 1 WHERE "walletPublicKey" IS NOT NULL;
