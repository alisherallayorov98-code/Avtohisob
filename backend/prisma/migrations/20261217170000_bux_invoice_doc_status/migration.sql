-- Buxgalteriya: Didox fakturalar ro'yxatidagi holat (rad etilgan / bekor qilingan fakturaga TTY yozilmaydi)
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "didoxDocStatus" TEXT;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "didoxDocStatusText" TEXT;
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "didoxDocStatusAt" TIMESTAMP(3);
