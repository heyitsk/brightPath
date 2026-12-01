-- CreateTable
CREATE TABLE "state_counsellings" (
    "stateId" UUID NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "counsellingBodyId" UUID,
    "seatsRule" TEXT,
    "whoCanApply" TEXT,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "state_counsellings_pkey" PRIMARY KEY ("stateId")
);

-- CreateTable
CREATE TABLE "counselling_steps" (
    "id" UUID NOT NULL,
    "stateId" UUID NOT NULL,
    "sort" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "date" DATE,
    "dateNote" TEXT,

    CONSTRAINT "counselling_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "state_counselling_sources" (
    "id" UUID NOT NULL,
    "stateId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "state_counselling_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "state_counsellings_status_idx" ON "state_counsellings"("status");

-- CreateIndex
CREATE INDEX "state_counsellings_counsellingBodyId_idx" ON "state_counsellings"("counsellingBodyId");

-- CreateIndex
CREATE INDEX "counselling_steps_stateId_sort_idx" ON "counselling_steps"("stateId", "sort");

-- CreateIndex
CREATE INDEX "state_counselling_sources_sourceId_idx" ON "state_counselling_sources"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "state_counselling_sources_stateId_sourceId_key" ON "state_counselling_sources"("stateId", "sourceId");

-- AddForeignKey
ALTER TABLE "state_counsellings" ADD CONSTRAINT "state_counsellings_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "states"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "state_counsellings" ADD CONSTRAINT "state_counsellings_counsellingBodyId_fkey" FOREIGN KEY ("counsellingBodyId") REFERENCES "counselling_bodies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselling_steps" ADD CONSTRAINT "counselling_steps_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "state_counsellings"("stateId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "state_counselling_sources" ADD CONSTRAINT "state_counselling_sources_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "state_counsellings"("stateId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "state_counselling_sources" ADD CONSTRAINT "state_counselling_sources_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
