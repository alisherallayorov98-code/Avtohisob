-- EkoHisob AI agent jurnali: kim, qachon, nima kiritdi (asl matn bilan) + taklif holati.
-- Faqat YANGI jadval (IF NOT EXISTS); mavjud jadvallarga tegmaydi.
CREATE TABLE IF NOT EXISTS "ekohisob_ai_logs" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "userName" TEXT NOT NULL DEFAULT '—',
  "chatId" TEXT,
  "kind" TEXT NOT NULL,
  "originalText" TEXT NOT NULL,
  "reply" TEXT,
  "action" TEXT,
  "payload" JSONB,
  "status" TEXT,
  "result" JSONB,
  "resultId" TEXT,
  "model" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "ekohisob_ai_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ekohisob_ai_logs_orgId_createdAt_idx" ON "ekohisob_ai_logs"("orgId", "createdAt");
CREATE INDEX IF NOT EXISTS "ekohisob_ai_logs_userId_createdAt_idx" ON "ekohisob_ai_logs"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "ekohisob_ai_logs_kind_status_idx" ON "ekohisob_ai_logs"("kind", "status");
