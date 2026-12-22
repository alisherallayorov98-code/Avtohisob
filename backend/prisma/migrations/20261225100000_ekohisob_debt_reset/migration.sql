-- "Qarzni noldan boshlash": boshlanish oyi va bekor qilish uchun eski qiymatlar.
ALTER TABLE "ekohisob_org_settings" ADD COLUMN IF NOT EXISTS "debtStartMonth" TEXT;
CREATE TABLE IF NOT EXISTS "ekohisob_debt_resets" (
  "id"             TEXT NOT NULL,
  "orgId"          TEXT NOT NULL,
  "startMonth"     TEXT NOT NULL,
  "prevStartMonth" TEXT,
  "totalAmount"    BIGINT NOT NULL,
  "entityCount"    INTEGER NOT NULL,
  "changes"        JSONB NOT NULL,
  "createdBy"      TEXT NOT NULL,
  "createdByName"  TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoneAt"       TIMESTAMP(3),
  "undoneBy"       TEXT,
  CONSTRAINT "ekohisob_debt_resets_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ekohisob_debt_resets_orgId_idx" ON "ekohisob_debt_resets"("orgId");
