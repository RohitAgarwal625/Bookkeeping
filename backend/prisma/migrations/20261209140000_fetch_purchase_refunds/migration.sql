-- AlterTable
ALTER TABLE "FetchPurchase" ADD COLUMN     "refundPaymentId" TEXT,
ADD COLUMN     "refundStatus" TEXT,
ADD COLUMN     "refundSubmitAt" TIMESTAMP(3),
ADD COLUMN     "refundTxid" TEXT,
ADD COLUMN     "refundedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "FetchPurchase_refundPaymentId_key" ON "FetchPurchase"("refundPaymentId");

