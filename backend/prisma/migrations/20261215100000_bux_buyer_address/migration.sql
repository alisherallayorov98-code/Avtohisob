-- Buxgalteriya / ETTN: fakturadagi xaridor manzili (tushirish manzili taklifi uchun)
ALTER TABLE "bux_invoices" ADD COLUMN IF NOT EXISTS "buyerAddress" TEXT;
