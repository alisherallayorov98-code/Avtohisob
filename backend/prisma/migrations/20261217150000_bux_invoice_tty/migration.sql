-- Buxgalteriya: faktura ↔ Didox TTY qamrovi, Didox rad etgan mashina, TTY mashinasini almashtirish tarixi
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "ttyStatus" TEXT;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "ttyQty" DECIMAL(14,3);
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "ttyNumbers" JSONB;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "ttyMatch" TEXT;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "ttyCheckedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "bux_invoices_orgId_ttyStatus_idx" ON "bux_invoices"("orgId", "ttyStatus");
ALTER TABLE "bux_vehicles" ADD COLUMN IF NOT EXISTS "didoxBlocked" TEXT;
ALTER TABLE "bux_vehicles" ADD COLUMN IF NOT EXISTS "didoxBlockedAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "reassignedFrom" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "reassignedAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "reassignedByName" TEXT;
