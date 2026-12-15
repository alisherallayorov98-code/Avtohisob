-- Buxgalteriya / ETTN: ELEX brauzer kengaytmasi orqali faktura olish
ALTER TABLE "bux_settings" ADD COLUMN IF NOT EXISTS "elexTokenHash" TEXT;
ALTER TABLE "bux_settings" ADD COLUMN IF NOT EXISTS "elexLastSyncAt" TIMESTAMP(3);
ALTER TABLE "bux_settings" ADD COLUMN IF NOT EXISTS "elexSyncCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "buyerOblastCode" TEXT;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "buyerRayonCode" TEXT;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "elexDocumentId" TEXT;
CREATE INDEX IF NOT EXISTS "bux_settings_elexTokenHash_idx" ON "bux_settings"("elexTokenHash");
