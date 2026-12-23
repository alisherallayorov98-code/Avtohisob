-- Reysga (TTY) aynan qaysi tovardan qancha yozilgani: [{ i, mxik, qty }] — qayta yuborish va qolganini yozishda o'zgarmasligi uchun
ALTER TABLE "bux_trips" ADD COLUMN IF NOT EXISTS "items" JSONB;
