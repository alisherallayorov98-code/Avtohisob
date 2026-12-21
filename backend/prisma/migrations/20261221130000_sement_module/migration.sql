-- Sement moduli: faqat YANGI jadvallar (IF NOT EXISTS); mavjud jadvallarga tegmaydi.
CREATE TABLE IF NOT EXISTS "sement_accounts" (
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "state" JSONB NOT NULL DEFAULT '{}',
  "version" BIGINT NOT NULL DEFAULT 0,
  "disabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sement_accounts_pkey" PRIMARY KEY ("slug")
);

CREATE TABLE IF NOT EXISTS "sement_backups" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "state" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sement_backups_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "sement_backups_slug_createdAt_idx" ON "sement_backups"("slug", "createdAt");

CREATE TABLE IF NOT EXISTS "sement_audit" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "ts" BIGINT NOT NULL,
  "entry" JSONB NOT NULL,
  CONSTRAINT "sement_audit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "sement_audit_slug_ts_idx" ON "sement_audit"("slug", "ts");
