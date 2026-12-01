-- CreateEnum
CREATE TYPE "CounsellingLevel" AS ENUM ('CENTRAL', 'STATE');

-- CreateEnum
CREATE TYPE "ClosingQuota" AS ENUM ('ALL_INDIA', 'STATE', 'MANAGEMENT', 'NRI', 'DEEMED', 'CENTRAL_INSTITUTE', 'ESIC', 'OTHER');

-- CreateEnum
CREATE TYPE "ReservationCategory" AS ENUM ('GENERAL', 'EWS', 'OBC', 'SC', 'ST');

-- CreateEnum
CREATE TYPE "CounsellingRound" AS ENUM ('ROUND_1', 'ROUND_2', 'ROUND_3', 'MOP_UP', 'STRAY');

-- AlterEnum
ALTER TYPE "ImportKind" ADD VALUE 'CLOSING_RANKS';

-- CreateTable
CREATE TABLE "counselling_bodies" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" "CounsellingLevel" NOT NULL,
    "stateId" UUID,
    "website" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "counselling_bodies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "closing_ranks" (
    "id" UUID NOT NULL,
    "collegeId" UUID NOT NULL,
    "counsellingBodyId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "quota" "ClosingQuota" NOT NULL,
    "quotaLabel" TEXT,
    "category" "ReservationCategory",
    "categoryLabel" TEXT NOT NULL,
    "isPwd" BOOLEAN NOT NULL DEFAULT false,
    "round" "CounsellingRound" NOT NULL,
    "closingRank" INTEGER NOT NULL,
    "closingScore" INTEGER,
    "stateRank" INTEGER,
    "seats" INTEGER,
    "sourceId" UUID NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "closing_ranks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "counselling_bodies_code_key" ON "counselling_bodies"("code");

-- CreateIndex
CREATE INDEX "counselling_bodies_stateId_idx" ON "counselling_bodies"("stateId");

-- CreateIndex
CREATE INDEX "closing_ranks_collegeId_year_idx" ON "closing_ranks"("collegeId", "year");

-- CreateIndex
CREATE INDEX "closing_ranks_counsellingBodyId_idx" ON "closing_ranks"("counsellingBodyId");

-- CreateIndex
CREATE INDEX "closing_ranks_sourceId_idx" ON "closing_ranks"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "closing_ranks_collegeId_year_counsellingBodyId_quota_catego_key" ON "closing_ranks"("collegeId", "year", "counsellingBodyId", "quota", "categoryLabel", "isPwd", "round");

-- AddForeignKey
ALTER TABLE "counselling_bodies" ADD CONSTRAINT "counselling_bodies_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_ranks" ADD CONSTRAINT "closing_ranks_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_ranks" ADD CONSTRAINT "closing_ranks_counsellingBodyId_fkey" FOREIGN KEY ("counsellingBodyId") REFERENCES "counselling_bodies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_ranks" ADD CONSTRAINT "closing_ranks_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
