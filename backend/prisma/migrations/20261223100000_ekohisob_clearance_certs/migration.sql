-- "Qarzdorlik yo'qligi to'g'risida ma'lumotnoma" jurnali
CREATE TABLE IF NOT EXISTS "ekohisob_clearance_certs" (
  "id"           TEXT NOT NULL,
  "orgId"        TEXT NOT NULL,
  "entityId"     TEXT NOT NULL,
  "number"       TEXT NOT NULL,
  "throughMonth" TEXT NOT NULL,
  "entityName"   TEXT NOT NULL,
  "entityStir"   TEXT,
  "issuedBy"     TEXT NOT NULL,
  "issuedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "verifyToken"  TEXT NOT NULL,
  CONSTRAINT "ekohisob_clearance_certs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ekohisob_clearance_certs_orgId_number_key" ON "ekohisob_clearance_certs"("orgId", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "ekohisob_clearance_certs_verifyToken_key" ON "ekohisob_clearance_certs"("verifyToken");
CREATE INDEX IF NOT EXISTS "ekohisob_clearance_certs_entityId_idx" ON "ekohisob_clearance_certs"("entityId");
