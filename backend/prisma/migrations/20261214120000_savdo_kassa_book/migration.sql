-- Savdo audit tuzatishlari: kassa daftari (to'lov/xarajat → smena) va mijoz qarz limiti
ALTER TABLE "savdo_payments" ADD COLUMN IF NOT EXISTS "kassaSmenaId" TEXT;
ALTER TABLE "savdo_expenses" ADD COLUMN IF NOT EXISTS "kassaSmenaId" TEXT;
ALTER TABLE "savdo_customers" ADD COLUMN IF NOT EXISTS "creditLimit" DECIMAL(14,2);
CREATE INDEX IF NOT EXISTS "savdo_payments_kassaSmenaId_idx" ON "savdo_payments"("kassaSmenaId");
CREATE INDEX IF NOT EXISTS "savdo_expenses_kassaSmenaId_idx" ON "savdo_expenses"("kassaSmenaId");
