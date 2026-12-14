-- Savdo: tannarx kalkulyatori (taxminiy import tannarxi, omborga ta'sir qilmaydi)
CREATE TABLE IF NOT EXISTS "savdo_cost_calcs" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "notes" TEXT,
  "input" JSONB NOT NULL,
  "totalCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "totalQty" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "savdo_cost_calcs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "savdo_cost_calcs_orgId_updatedAt_idx" ON "savdo_cost_calcs"("orgId", "updatedAt");
