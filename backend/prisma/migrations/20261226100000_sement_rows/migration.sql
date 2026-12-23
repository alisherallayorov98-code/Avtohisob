-- Sement: yozuvlar alohida jadvalda. Faqat YANGI jadval va ustun; ma'lumot bu yerda ko'chirilmaydi (dastur o'zi, zaxira bilan ko'chiradi).
CREATE TABLE IF NOT EXISTS "sement_rows" (
  "slug" TEXT NOT NULL,
  "coll" TEXT NOT NULL,
  "rid" TEXT NOT NULL,
  "data" JSONB,
  "ver" BIGINT NOT NULL,
  "pos" BIGSERIAL NOT NULL,
  "deleted" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "sement_rows_pkey" PRIMARY KEY ("slug", "coll", "rid")
);
CREATE INDEX IF NOT EXISTS "sement_rows_slug_ver_idx" ON "sement_rows"("slug", "ver");
ALTER TABLE "sement_accounts" ADD COLUMN IF NOT EXISTS "rowsAt" BIGINT;
