-- Tahlil: robot oldindan aytgan xavflar jurnali (oldi olindimi, kechikdimi — robot o'zini tekshiradi)
CREATE TABLE IF NOT EXISTS "insight_forecasts" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "vehicleId" TEXT,
  "title" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "firstDueAt" TIMESTAMP(3),
  "dueAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "announcedAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "sentById" TEXT,
  CONSTRAINT "insight_forecasts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "insight_forecasts_orgId_key_key" ON "insight_forecasts"("orgId", "key");
CREATE INDEX IF NOT EXISTS "insight_forecasts_orgId_status_idx" ON "insight_forecasts"("orgId", "status");
