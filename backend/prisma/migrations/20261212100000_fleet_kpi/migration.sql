-- AutoHisob KPI (mexanik + haydovchi): ko'rsatkich sozlamasi, chiqarilgan xodimlar, oy snapshoti
CREATE TABLE IF NOT EXISTS "fleet_kpi_indicators" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "target" DOUBLE PRECISION NOT NULL,
  "weight" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fleet_kpi_indicators_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "fleet_kpi_indicators_orgId_role_metric_key" ON "fleet_kpi_indicators"("orgId", "role", "metric");

CREATE TABLE IF NOT EXISTS "fleet_kpi_settings" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "excludedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fleet_kpi_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "fleet_kpi_settings_orgId_key" ON "fleet_kpi_settings"("orgId");

CREATE TABLE IF NOT EXISTS "fleet_kpi_periods" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "snapshot" JSONB,
  "closedAt" TIMESTAMP(3),
  "closedBy" TEXT,
  "reopenedCount" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "fleet_kpi_periods_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "fleet_kpi_periods_orgId_month_key" ON "fleet_kpi_periods"("orgId", "month");
