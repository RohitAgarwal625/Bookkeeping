-- AlterTable
ALTER TABLE "User" ADD COLUMN     "purchasedFetches" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "FetchPurchase" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "piPaymentId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "amount" DECIMAL(18,7) NOT NULL,
    "fetches" INTEGER NOT NULL,
    "txHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FetchPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FetchPurchase_piPaymentId_key" ON "FetchPurchase"("piPaymentId");

-- CreateIndex
CREATE INDEX "FetchPurchase_userId_createdAt_idx" ON "FetchPurchase"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "FetchPurchase" ADD CONSTRAINT "FetchPurchase_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

