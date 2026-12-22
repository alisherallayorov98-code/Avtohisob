// EkoHisob staging qorovuli — barcha staging skriptlari (anonimlashtirish, ishga tushirgich, 1A skriptlari) SHUNI ishlatadi.
//
//   loadStagingEnv()  — begona kalitlarni tozalaydi, `backend/.env.staging`ni yuklaydi (backend/.env'ga TEGMAYDI)
//   assertStagingDb() — EKO_STAGING=1 · baza mahalliy · bazaning nomida "staging" · aks holda exit 1
//   stagingPrisma()   — DATABASE_URL'ni aniq uzatadigan PrismaClient (tasodifan boshqa .env'dan olmaydi)
//
// Faqat `npx tsx scripts/eko-staging-*.ts` bilan ishlatiladi; CI'ga ulanmaydi.

import * as fs from 'fs'
import * as path from 'path'
import dotenv from 'dotenv'
import { PrismaClient } from '@prisma/client'
import { checkStagingDb, scrubSensitiveEnv, lockEnv } from '../src/modules/ekohisob/lib/stagingGuard'

export const STAGING_ENV_FILE = process.env.EKO_STAGING_ENV_FILE
  ? path.resolve(process.env.EKO_STAGING_ENV_FILE)
  : path.resolve(__dirname, '..', '.env.staging')

export function loadStagingEnv(): void {
  if (!fs.existsSync(STAGING_ENV_FILE)) {
    console.error(`❌ STAGING: ${STAGING_ENV_FILE} topilmadi. docs/ekohisob-staging.md (3-qadam) bo'yicha yarating.`)
    process.exit(1)
  }
  // Avval begona kalitlar (PowerShell profilidan qolgan bot tokenlari va h.k.) o'chiriladi, KEYIN .env.staging yoziladi.
  const scrubbed = scrubSensitiveEnv(process.env)
  const parsed = dotenv.parse(fs.readFileSync(STAGING_ENV_FILE))
  for (const [k, v] of Object.entries(parsed)) process.env[k] = v
  // Prisma klienti backend/.env'dan bot tokenlarini qaytarib kiritmasin (server.ts importida).
  process.env = lockEnv(process.env, Object.keys(parsed))
  console.log(`[staging] ${scrubbed} ta begona kalit tozalandi; .env.staging'dan ${Object.keys(parsed).length} ta qiymat yuklandi`)
}

export function assertStagingDb(): void {
  const r = checkStagingDb(process.env)
  if (!r.ok) {
    console.error(`❌ STAGING QOROVULI to'xtatdi: ${r.reason}`)
    console.error("   Bu skript faqat mahalliy staging bazasida ishlaydi (baza nomida 'staging' bo'lishi shart).")
    process.exit(1)
  }
  console.log(`[staging] baza: ${r.db} @ ${r.host}`)
}

/** Har doim aniq URL bilan — Prisma'ning o'z .env qidiruviga tayanmaydi. */
export function stagingPrisma(): PrismaClient {
  return new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } })
}
