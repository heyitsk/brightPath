-- The unique key of a closing rank now includes the quota label for quota OTHER, so two "other" lists at one college
-- (e.g. Andhra Pradesh B1 "open to all India" and B2 "AP local") are two rows. quotaKey is "" for every other quota.
-- Never makes an existing row clash: the new key is the old key plus one more column.

-- AlterTable
ALTER TABLE "closing_ranks" ADD COLUMN "quotaKey" TEXT NOT NULL DEFAULT '';

-- Existing OTHER rows: the label, trimmed, spaces collapsed, lower case (same rule as quotaKeyOf in the code).
UPDATE "closing_ranks"
SET "quotaKey" = lower(btrim(regexp_replace(COALESCE("quotaLabel", ''), '\s+', ' ', 'g')))
WHERE "quota" = 'OTHER';

-- DropIndex
DROP INDEX "closing_ranks_collegeId_year_counsellingBodyId_quota_catego_key";

-- CreateIndex
CREATE UNIQUE INDEX "closing_ranks_collegeId_year_counsellingBodyId_quota_quotaK_key" ON "closing_ranks"("collegeId", "year", "counsellingBodyId", "quota", "quotaKey", "categoryLabel", "isPwd", "round");
