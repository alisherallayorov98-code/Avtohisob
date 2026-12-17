-- Buxgalteriya: TTY nazorati — Didox bergan xato matni (Farq tahlili shundan o'rganadi)
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxError" TEXT;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxErrorAt" TIMESTAMP(3);
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "didoxErrorByName" TEXT;
