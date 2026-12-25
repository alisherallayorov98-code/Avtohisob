-- Buxgalteriya: Didox'da bekor qilingan TTY raqamlari (qamrovga sanalmaydi, raqami qayta ishlatilmaydi)
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "ttyVoidNumbers" JSONB;
