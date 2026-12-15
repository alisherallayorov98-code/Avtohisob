-- Buxgalteriya moduli: ETTN (AvtoETTN'dan ko'chirildi)
CREATE TABLE IF NOT EXISTS "bux_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'accountant',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isMirror" BOOLEAN NOT NULL DEFAULT false,
    "orgId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bux_users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bux_settings" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "companyName" TEXT,
    "companyTin" TEXT,
    "loadingOblast" TEXT NOT NULL DEFAULT '1726',
    "loadingRayon" TEXT NOT NULL DEFAULT '13',
    "loadingAddress" TEXT,
    "deliveryCostPerKm" DECIMAL(12,2) NOT NULL DEFAULT 1,
    "soliqApiUrl" TEXT,
    "soliqApiKey" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bux_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bux_vehicles" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "vehicleModel" TEXT,
    "trailerPlate" TEXT,
    "trailerModel" TEXT,
    "driverName" TEXT,
    "driverPinfl" TEXT,
    "driverPhone" TEXT,
    "maxCapacity" DECIMAL(10,3) NOT NULL,
    "maxDailyTrips" INTEGER NOT NULL DEFAULT 2,
    "cargoType" TEXT NOT NULL DEFAULT 'any',
    "ownerType" TEXT NOT NULL DEFAULT 'own',
    "customerTin" TEXT,
    "carrierName" TEXT,
    "carrierTin" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "pausedUntil" TEXT,
    "sourceVehicleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bux_vehicles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bux_customers" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "tin" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "addresses" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bux_customers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bux_invoices" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'pdf',
    "roamingId" TEXT,
    "didoxId" TEXT,
    "invoiceNumber" TEXT NOT NULL,
    "invoiceDate" TEXT NOT NULL,
    "buyerTin" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "contractNumber" TEXT,
    "contractDate" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL,
    "totalSum" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "packaging" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "fileName" TEXT,
    "written" BOOLEAN NOT NULL DEFAULT false,
    "writtenAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bux_invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bux_ettn_batches" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "file" BYTEA NOT NULL,
    "invoiceCount" INTEGER NOT NULL,
    "tripCount" INTEGER NOT NULL,
    "totalTons" DECIMAL(14,3) NOT NULL,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bux_ettn_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bux_trips" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "batchId" TEXT,
    "date" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "ttnNumber" TEXT NOT NULL,
    "buyerTin" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "packaging" TEXT NOT NULL DEFAULT 'any',
    "vehicleId" TEXT,
    "plateNumber" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bux_trips_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "bux_users_orgId_idx" ON "bux_users"("orgId");

CREATE UNIQUE INDEX IF NOT EXISTS "bux_users_email_orgId_key" ON "bux_users"("email", "orgId");

CREATE UNIQUE INDEX IF NOT EXISTS "bux_settings_orgId_key" ON "bux_settings"("orgId");

CREATE INDEX IF NOT EXISTS "bux_vehicles_orgId_idx" ON "bux_vehicles"("orgId");

CREATE UNIQUE INDEX IF NOT EXISTS "bux_customers_orgId_tin_key" ON "bux_customers"("orgId", "tin");

CREATE INDEX IF NOT EXISTS "bux_invoices_orgId_written_idx" ON "bux_invoices"("orgId", "written");

CREATE INDEX IF NOT EXISTS "bux_invoices_orgId_roamingId_idx" ON "bux_invoices"("orgId", "roamingId");

CREATE INDEX IF NOT EXISTS "bux_invoices_orgId_invoiceDate_idx" ON "bux_invoices"("orgId", "invoiceDate");

CREATE INDEX IF NOT EXISTS "bux_ettn_batches_orgId_createdAt_idx" ON "bux_ettn_batches"("orgId", "createdAt");

CREATE INDEX IF NOT EXISTS "bux_trips_orgId_date_idx" ON "bux_trips"("orgId", "date");

CREATE INDEX IF NOT EXISTS "bux_trips_invoiceId_idx" ON "bux_trips"("invoiceId");
