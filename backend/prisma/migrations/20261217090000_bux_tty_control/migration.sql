-- Buxgalteriya: TTY nazorati — Didox tekshiruvi, qayta yuborish, qo'lda belgi, tushirish manzili (qayta fayl uchun)
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxLookedAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxSource" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxNote" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxMarkedByName" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxMarkedAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "retryBatchId" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "retriedAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "addrOblast" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "addrRayon" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "addrStreet" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "addrHouse" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "addrText" TEXT;
CREATE INDEX IF NOT EXISTS "bux_trips_retryBatchId_idx" ON "bux_trips"("retryBatchId");
ALTER TABLE "bux_ettn_batches" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'main';
