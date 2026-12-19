-- D-293: one whole-course fee per college instead of one fee row per course year.
-- The per-year rows are folded into the new columns before the table is dropped.

-- AlterTable
ALTER TABLE "colleges" ADD COLUMN     "feeCheckedAt" TIMESTAMP(3),
ADD COLUMN     "feeCurrency" VARCHAR(3),
ADD COLUMN     "totalFee" DECIMAL(14,2);

-- Copy the fee rows into the total, only where the old table held an honest whole-course figure:
-- the course length is known, there is exactly one row for every course year (1..ceil(months/12)) and all rows share one
-- currency. Anything else (missing years, mixed currencies) is left empty for staff to fill, exactly as the old rupee total was.
WITH per_college AS (
  SELECT f."collegeId",
         MIN(f."currency")                              AS currency,
         COUNT(DISTINCT f."currency")                   AS currencies,
         COUNT(*)                                       AS lines,
         MAX(f."yearNumber")                            AS max_year,
         MIN(f."yearNumber")                            AS min_year,
         SUM(f."tuition" + f."hostel" + f."other")      AS total,
         MAX(f."checkedAt")                             AS checked_at
  FROM "college_fee_lines" f
  GROUP BY f."collegeId"
)
UPDATE "colleges" c
SET "totalFee" = p.total,
    "feeCurrency" = p.currency,
    "feeCheckedAt" = p.checked_at
FROM per_college p
WHERE p."collegeId" = c."id"
  AND c."courseLengthMonths" IS NOT NULL
  AND p.currencies = 1
  AND p.min_year = 1
  AND p.lines = CEIL(c."courseLengthMonths" / 12.0)
  AND p.max_year = CEIL(c."courseLengthMonths" / 12.0);

-- Keep where the figures came from: each fee row's source becomes a FEE_NOTICE source link on the college.
INSERT INTO "college_source_links" ("id", "collegeId", "sourceId", "purpose", "checkedAt", "createdAt")
SELECT gen_random_uuid(), f."collegeId", f."sourceId", 'FEE_NOTICE', COALESCE(MAX(f."checkedAt"), NOW()), NOW()
FROM "college_fee_lines" f
WHERE f."sourceId" IS NOT NULL
GROUP BY f."collegeId", f."sourceId"
ON CONFLICT ("collegeId", "sourceId", "purpose") DO NOTHING;

-- Re-price with the new rule (total x today's rate, rounded once); null where there is no fee or no rate.
UPDATE "colleges" c
SET "totalCourseFeeInr" = CASE
      WHEN c."totalFee" IS NULL THEN NULL
      WHEN c."feeCurrency" = 'INR' THEN ROUND(c."totalFee")::INTEGER
      ELSE (SELECT ROUND(c."totalFee" * r."rateToInr")::INTEGER FROM "fx_rates" r WHERE r."currency" = c."feeCurrency")
    END,
    "totalFeeCalculatedAt" = CASE WHEN c."totalFee" IS NULL THEN NULL ELSE NOW() END
WHERE c."totalFee" IS NOT NULL OR c."totalCourseFeeInr" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "college_fee_lines" DROP CONSTRAINT "college_fee_lines_collegeId_fkey";

-- DropForeignKey
ALTER TABLE "college_fee_lines" DROP CONSTRAINT "college_fee_lines_sourceId_fkey";

-- DropTable
DROP TABLE "college_fee_lines";

-- CreateIndex
CREATE INDEX "colleges_feeCurrency_idx" ON "colleges"("feeCurrency");
