-- CreateEnum
CREATE TYPE "ContentPageKind" AS ENUM ('ABOUT', 'CONTACT', 'LEGAL', 'HOW_WE_CHECK', 'GUIDE');

-- CreateTable
CREATE TABLE "content_pages" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "ContentPageKind" NOT NULL,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "body" TEXT,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "authorName" TEXT,
    "reviewedBy" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "sort" INTEGER NOT NULL DEFAULT 1000,
    "firstPublishedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_page_sources" (
    "id" UUID NOT NULL,
    "pageId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "content_page_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "content_pages_slug_key" ON "content_pages"("slug");

-- CreateIndex
CREATE INDEX "content_pages_kind_status_sort_idx" ON "content_pages"("kind", "status", "sort");

-- CreateIndex
CREATE INDEX "content_page_sources_sourceId_idx" ON "content_page_sources"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "content_page_sources_pageId_sourceId_key" ON "content_page_sources"("pageId", "sourceId");

-- AddForeignKey
ALTER TABLE "content_page_sources" ADD CONSTRAINT "content_page_sources_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "content_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_page_sources" ADD CONSTRAINT "content_page_sources_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
