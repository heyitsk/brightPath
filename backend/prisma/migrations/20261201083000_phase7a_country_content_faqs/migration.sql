-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "FaqScope" AS ENUM ('GLOBAL', 'RANK_PREDICTOR', 'COLLEGE_FINDER', 'COUNTRY', 'STATE', 'GUIDE');

-- CreateTable
CREATE TABLE "country_contents" (
    "countryId" UUID NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "intro" TEXT,
    "whyStudy" TEXT[],
    "recognitionExplainer" TEXT,
    "recognitionRules" JSONB NOT NULL DEFAULT '[]',
    "admissionSteps" TEXT[],
    "cautions" TEXT[],
    "costRows" JSONB NOT NULL DEFAULT '[]',
    "costNote" TEXT,
    "typicalFeeMinInr" INTEGER,
    "typicalFeeMaxInr" INTEGER,
    "courseLengthMonths" INTEGER,
    "teachingLanguage" TEXT,
    "intakeMonths" INTEGER[],
    "winterLow" TEXT,
    "currency" VARCHAR(3),
    "heroImageUrl" TEXT,
    "heroImageHint" TEXT,
    "writtenBy" TEXT,
    "reviewedBy" TEXT,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "country_contents_pkey" PRIMARY KEY ("countryId")
);

-- CreateTable
CREATE TABLE "country_content_sources" (
    "id" UUID NOT NULL,
    "countryId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "country_content_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faqs" (
    "id" UUID NOT NULL,
    "scope" "FaqScope" NOT NULL,
    "refId" UUID,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faqs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "country_contents_status_idx" ON "country_contents"("status");

-- CreateIndex
CREATE INDEX "country_content_sources_sourceId_idx" ON "country_content_sources"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "country_content_sources_countryId_sourceId_key" ON "country_content_sources"("countryId", "sourceId");

-- CreateIndex
CREATE INDEX "faqs_scope_refId_sort_idx" ON "faqs"("scope", "refId", "sort");

-- AddForeignKey
ALTER TABLE "country_contents" ADD CONSTRAINT "country_contents_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "countries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_content_sources" ADD CONSTRAINT "country_content_sources_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "country_contents"("countryId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_content_sources" ADD CONSTRAINT "country_content_sources_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
