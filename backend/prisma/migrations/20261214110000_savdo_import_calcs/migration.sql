-- Savdo: import bojxona kalkulyatori — saqlangan hisoblar
CREATE TABLE IF NOT EXISTS "savdo_import_calcs" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "payload" JSONB NOT NULL,
  "totals" JSONB NOT NULL,
  "purchaseDocId" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "savdo_import_calcs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "savdo_import_calcs_orgId_createdAt_idx" ON "savdo_import_calcs"("orgId", "createdAt");
