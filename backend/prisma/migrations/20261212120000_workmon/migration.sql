-- Xodimlar faolligi (ishxona kompyuterlari): qurilmalar, daqiqalik faollik, sozlama
CREATE TABLE IF NOT EXISTS "workmon_devices" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "employeeName" TEXT NOT NULL,
  "note" TEXT,
  "code" TEXT,
  "codeExpiresAt" TIMESTAMP(3),
  "tokenHash" TEXT,
  "hostname" TEXT,
  "windowsUser" TEXT,
  "agentVersion" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "consentAt" TIMESTAMP(3),
  "consentText" TEXT,
  "stoppedAt" TIMESTAMP(3),
  "lastSeenAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workmon_devices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "workmon_devices_code_key" ON "workmon_devices"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "workmon_devices_tokenHash_key" ON "workmon_devices"("tokenHash");
CREATE INDEX IF NOT EXISTS "workmon_devices_orgId_idx" ON "workmon_devices"("orgId");

CREATE TABLE IF NOT EXISTS "workmon_minutes" (
  "id" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "minute" TIMESTAMP(3) NOT NULL,
  "activeSec" INTEGER NOT NULL,
  "app" TEXT NOT NULL,
  "domain" TEXT,
  "title" TEXT,
  CONSTRAINT "workmon_minutes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "workmon_minutes_deviceId_minute_key" ON "workmon_minutes"("deviceId", "minute");
CREATE INDEX IF NOT EXISTS "workmon_minutes_orgId_minute_idx" ON "workmon_minutes"("orgId", "minute");

CREATE TABLE IF NOT EXISTS "workmon_settings" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "workStart" TEXT NOT NULL DEFAULT '08:00',
  "workEnd" TEXT NOT NULL DEFAULT '18:00',
  "lunchStart" TEXT DEFAULT '13:00',
  "lunchEnd" TEXT DEFAULT '14:00',
  "workDays" INTEGER[] DEFAULT ARRAY[1,2,3,4,5,6]::INTEGER[],
  "idleSec" INTEGER NOT NULL DEFAULT 300,
  "trackTitles" BOOLEAN NOT NULL DEFAULT false,
  "retentionDays" INTEGER NOT NULL DEFAULT 90,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workmon_settings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "workmon_settings_orgId_key" ON "workmon_settings"("orgId");
