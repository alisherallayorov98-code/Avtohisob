-- Buxgalteriya: xavfli amallar jurnali (ommaviy o'chirish va h.k.) — kim, qachon, nima
CREATE TABLE IF NOT EXISTS "bux_audit_logs" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "userId" TEXT,
  "userName" TEXT,
  "action" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bux_audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "bux_audit_logs_orgId_createdAt_idx" ON "bux_audit_logs"("orgId", "createdAt");
