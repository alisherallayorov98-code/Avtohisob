-- EkoHisob 0A: ishonchlilik qatlami — yetakchi ijarasi, cron ishlari holati, pul yaxlitligi tekshiruvi.
-- Faqat YANGI jadvallar (IF NOT EXISTS); mavjud jadvallarga TEGMAYDI. Hech narsa o'chirilmaydi.

-- 1) Yetakchi ijarasi: PM2 cluster'da bir nechta jarayon bo'lsa, cron va Telegram polling FAQAT bittasida
--    ishlasin. Muddat DB soati (now()) bilan hisoblanadi — jarayonlar soatiga bog'liq emas, shuning uchun TIMESTAMPTZ.
CREATE TABLE IF NOT EXISTS "ekohisob_leader_leases" (
  "name" TEXT NOT NULL,
  "holderId" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ekohisob_leader_leases_pkey" PRIMARY KEY ("name")
);

-- 2) Cron ishlarining oxirgi holati ("Tizim holati" sahifasi shu yerdan o'qiydi).
--    lastError ≤ 500 belgi, ism/telefon/STIR yozilmaydi.
CREATE TABLE IF NOT EXISTS "ekohisob_job_status" (
  "name" TEXT NOT NULL,
  "lastStartedAt" TIMESTAMPTZ(3),
  "lastFinishedAt" TIMESTAMPTZ(3),
  "lastOk" BOOLEAN,
  "lastError" TEXT,
  "lastHolder" TEXT,
  "runs" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ekohisob_job_status_pkey" PRIMARY KEY ("name")
);

-- 3) Pul yaxlitligi tekshiruvi natijasi: har tashkilot uchun har ishga tushishda bitta qator.
--    Mijoz nomi/telefon/STIR SAQLANMAYDI (faqat id va raqamlar). 90 kundan eskilari kod tomonidan tozalanadi.
CREATE TABLE IF NOT EXISTS "ekohisob_integrity_runs" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "startedAt" TIMESTAMPTZ(3) NOT NULL,
  "finishedAt" TIMESTAMPTZ(3) NOT NULL,
  "status" TEXT NOT NULL,
  "counts" JSONB NOT NULL,
  "sample" JSONB NOT NULL,
  "error" TEXT,
  CONSTRAINT "ekohisob_integrity_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ekohisob_integrity_runs_orgId_startedAt_idx" ON "ekohisob_integrity_runs"("orgId", "startedAt" DESC);
