-- Tuman (filial) bo'yicha alohida korxona rekvizitlari. Yozuv bo'lmasa umumiy rekvizit ishlatiladi.
CREATE TABLE IF NOT EXISTS "ekohisob_district_requisites" (
  "districtId"      TEXT NOT NULL,
  "orgId"           TEXT NOT NULL,
  "orgOfficialName" TEXT,
  "orgStir"         TEXT,
  "orgAddress"      TEXT,
  "orgPhone"        TEXT,
  "orgBankAccount"  TEXT,
  "orgBankName"     TEXT,
  "orgMfo"          TEXT,
  "orgDirector"     TEXT,
  "orgAccountant"   TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ekohisob_district_requisites_pkey" PRIMARY KEY ("districtId")
);
CREATE INDEX IF NOT EXISTS "ekohisob_district_requisites_orgId_idx" ON "ekohisob_district_requisites"("orgId");
