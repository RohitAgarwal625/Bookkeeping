-- AlterTable: every user starts with 0 automatic fetches used (past scans are not counted).
ALTER TABLE "User" ADD COLUMN     "automaticFetches" INTEGER NOT NULL DEFAULT 0;
