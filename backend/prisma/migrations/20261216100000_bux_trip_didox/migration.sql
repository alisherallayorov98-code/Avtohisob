-- Buxgalteriya: Didox bilan solishtirish — har reys (TTY) Didox'da topilgan holati (sent | draft | rejected), bo'sh — hali tasdiqlanmagan
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxStatus" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxCheckedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "bux_trips_batchId_idx" ON "bux_trips"("batchId");
