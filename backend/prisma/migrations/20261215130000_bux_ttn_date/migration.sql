-- Buxgalteriya: TTY sanasi qoidasi (ortga sana chegarasi) va kechikkan reys belgisi
ALTER TABLE "bux_settings" ADD COLUMN IF NOT EXISTS "ttnBackdateDays" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "lateDays" INTEGER NOT NULL DEFAULT 0;
