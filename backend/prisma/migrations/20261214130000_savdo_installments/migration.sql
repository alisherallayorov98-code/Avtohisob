-- Savdo: rassrochka (bo'lib to'lash) maydonlari
ALTER TABLE "savdo_sales" ADD COLUMN IF NOT EXISTS "installmentMonths" INTEGER;
ALTER TABLE "savdo_sales" ADD COLUMN IF NOT EXISTS "installmentDown" DECIMAL(14,2);
ALTER TABLE "savdo_sales" ADD COLUMN IF NOT EXISTS "installmentMarkupPct" DECIMAL(5,2);
ALTER TABLE "savdo_sales" ADD COLUMN IF NOT EXISTS "installmentMarkup" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "savdo_sales" ADD COLUMN IF NOT EXISTS "installmentFirstDue" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "savdo_sales_orgId_installmentMonths_idx" ON "savdo_sales"("orgId", "installmentMonths");
