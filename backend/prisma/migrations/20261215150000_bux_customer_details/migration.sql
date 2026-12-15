-- Buxgalteriya mijozlari: fakturadan olingan rekvizitlar (rahbar, telefon, hisob raqami, MFO, QQS kodi, yuridik manzil)
ALTER TABLE "bux_customers" ADD COLUMN IF NOT EXISTS "details" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "bux_customers" ADD COLUMN IF NOT EXISTS "checkedAt" TIMESTAMP(3);
