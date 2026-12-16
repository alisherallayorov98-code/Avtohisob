-- Buxgalteriya: Didox TTN importi — yuk jo'natuvchi mas'ul shaxs JShShIR'i va IKPU -> o'lchov birligi kodi jadvali
ALTER TABLE "bux_settings" ADD COLUMN IF NOT EXISTS "loadingResponsiblePinfl" TEXT;
ALTER TABLE "bux_settings" ADD COLUMN IF NOT EXISTS "unitCodes" JSONB NOT NULL DEFAULT '{}';
