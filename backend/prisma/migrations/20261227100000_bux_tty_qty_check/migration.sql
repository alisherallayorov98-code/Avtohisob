-- Didox'dagi TTY miqdori/hujjatlar soni saytdagi reysga mos emasligi, tekshirilgan payt va fayl qatorlari tuzilishi
-- (1 — eski: hujjat maydonlari har tovar qatorida takrorlangan, Didox alohida TTY'larga bo'lgan; 2 — to'g'ri)
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxMismatch" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxQtyAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "fileLayout" INTEGER NOT NULL DEFAULT 1;
