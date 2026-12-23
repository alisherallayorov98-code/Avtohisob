-- Buxgalteriya: bitta hisobda bir nechta korxona. Har qo'shimcha korxonaning id'si — uning bux_* jadvallaridagi "orgId"si,
-- shuning uchun faktura/TTY/mashina/mijoz/sozlama o'z-o'zidan alohida. Asosiy korxona — ownerOrgId'ning o'zi (bu yerda yozuvi yo'q).
CREATE TABLE IF NOT EXISTS "bux_companies" (
  "id" TEXT NOT NULL,
  "ownerOrgId" TEXT NOT NULL,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bux_companies_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "bux_companies_ownerOrgId_idx" ON "bux_companies"("ownerOrgId");
-- Bir nechta korxonaga biriktirilgan bitta mashina: nusxalar shu kalit bilan bog'lanadi
ALTER TABLE "bux_vehicles" ADD COLUMN IF NOT EXISTS "sharedId" TEXT;
CREATE INDEX IF NOT EXISTS "bux_vehicles_sharedId_idx" ON "bux_vehicles"("sharedId");
