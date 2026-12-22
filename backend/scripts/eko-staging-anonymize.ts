// EkoHisob staging bazasini anonimlashtirish.
//
//   cd backend
//   npx tsx scripts/eko-staging-anonymize.ts                      (dry-run: hammasi bajariladi, so'ng BEKOR qilinadi)
//   npx tsx scripts/eko-staging-anonymize.ts --yes                (haqiqatan yozadi)
//   npx tsx scripts/eko-staging-anonymize.ts --yes --password X   (staging paroli o'zingiznikidek)
//
// Faqat `ekohisob_*` jadvallari. Bitta tranzaksiya. Qayta ishga tushirish xavfsiz (niqoblangan qiymat qayta niqoblanmaydi).
// Pul, sana, oy, hajm, koordinata o'zgarmaydi. Chiqishda faqat sonlar va sun'iy kirish nomlari — haqiqiy ma'lumot yo'q.
// Qoidalar (`FIELD_POLICY`) — src/modules/ekohisob/lib/anonymize.ts.

import { randomInt } from 'crypto'
import bcrypt from 'bcrypt'
import type { Prisma } from '@prisma/client'
import { loadStagingEnv, assertStagingDb, stagingPrisma } from './eko-staging-guard'
import {
  FIELD_POLICY, MODEL_TABLE, PRIMARY_KEY, MASK_TEXT, isAutoKeepField,
  maskDigits, maskJson, fakeStir, isMaskedStir, maxMaskedStirN, buildValueMap, fakePhone, isMaskedPhone, phoneKey,
  isMaskedName, orgName, staffName, contactName, addressText, contractNo, entityCode, caseNo, providerName, bankAccount,
  staffSlug, staffLogin, STAGING_LOGIN_RE, generateStagingPassword,
} from '../src/modules/ekohisob/lib/anonymize'

const args = process.argv.slice(2)
const APPLY = args.includes('--yes')
const ALLOW_UNCOVERED = args.includes('--allow-uncovered')
const pwIdx = args.indexOf('--password')
const PASSWORD = (pwIdx >= 0 && args[pwIdx + 1]) || process.env.EKO_STAGING_PASSWORD
  || generateStagingPassword(() => randomInt(0, 1_000_000) / 1_000_000)

loadStagingEnv()
assertStagingDb()
const prisma = stagingPrisma()

class DryRun extends Error {}

type Tx = Prisma.TransactionClient
type Row = Record<string, any>

const report: Array<[string, number]> = []
const note = (what: string, n: number) => report.push([what, n])
const chunk = <T>(a: T[], size: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < a.length; i += size) out.push(a.slice(i, i + size))
  return out
}
const q = (tx: Tx, sql: string, ...p: unknown[]) => tx.$queryRawUnsafe<Row[]>(sql, ...p)
const x = (tx: Tx, sql: string, ...p: unknown[]) => tx.$executeRawUnsafe(sql, ...p)
const T = (model: string) => `"${MODEL_TABLE[model]}"`
const BATCH = 2000

/** Siyosatga kirmagan matn/JSON ustunlari (bazadagi haqiqiy ustunlar bo'yicha). */
async function uncoveredColumns(tx: Tx): Promise<string[]> {
  const byTable = new Map(Object.entries(MODEL_TABLE).map(([m, t]) => [t, m]))
  const rows = await q(tx, `SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name LIKE 'ekohisob\\_%'
      AND data_type IN ('text', 'character varying', 'json', 'jsonb')`)
  const out: string[] = []
  for (const r of rows) {
    const model = byTable.get(r.table_name)
    if (!model) { out.push(`${r.table_name}.${r.column_name} (jadval siyosatda yo'q)`); continue }
    if (isAutoKeepField(r.column_name) || r.column_name in (FIELD_POLICY[model] ?? {})) continue
    out.push(`${r.table_name}.${r.column_name}`)
  }
  return out.sort()
}

async function main(tx: Tx): Promise<{ logins: string[] }> {
  const bad = await uncoveredColumns(tx)
  if (bad.length) {
    console.warn(`⚠ Siyosatga kirmagan ustunlar (${bad.length}): ${bad.join(', ')}`)
    if (APPLY && !ALLOW_UNCOVERED) {
      throw new Error("Yangi ustun(lar) niqoblash siyosatida yo'q. lib/anonymize.ts FIELD_POLICY'ga qo'shing (yoki --allow-uncovered).")
    }
  }

  // ── 1. Xodimlar ────────────────────────────────────────────────────────────
  const users = await q(tx, `SELECT id, email, role, "isMirror", "fullName" FROM ${T('EkoHisobUser')} ORDER BY "createdAt", id`)
  const slugMax = new Map<string, number>()
  let nameN = 0
  for (const u of users) {
    const m = STAGING_LOGIN_RE.exec(u.email)
    if (m) slugMax.set(m[1], Math.max(slugMax.get(m[1]) ?? 0, Number(m[2])))
    const nm = /^Xodim (\d+)$/.exec(u.fullName)
    if (nm) nameN = Math.max(nameN, Number(nm[1]))
  }
  const hash = await bcrypt.hash(PASSWORD, 10)
  const uIds: string[] = [], uEmails: string[] = [], uNames: string[] = []
  const userName = new Map<string, string>()
  for (const u of users) {
    let email = u.email as string
    if (!STAGING_LOGIN_RE.test(email)) {
      const slug = staffSlug(u.role, !!u.isMirror)
      const n = (slugMax.get(slug) ?? 0) + 1
      slugMax.set(slug, n)
      email = staffLogin(u.role, n, !!u.isMirror)
    }
    const name = isMaskedName(u.fullName, 'Xodim') ? u.fullName as string : staffName(++nameN)
    uIds.push(u.id); uEmails.push(email); uNames.push(name)
    userName.set(u.id, name)
  }
  for (const part of chunk(uIds.map((id, i) => [id, uEmails[i], uNames[i]]), BATCH)) {
    await x(tx, `UPDATE ${T('EkoHisobUser')} u SET email = v.email, "fullName" = v.name, "passwordHash" = $4,
        "failedLogins" = 0, "lockedUntil" = NULL, "mustChangePassword" = false
      FROM unnest($1::text[], $2::text[], $3::text[]) AS v(id, email, name) WHERE u.id = v.id`,
      part.map(p => p[0]), part.map(p => p[1]), part.map(p => p[2]), hash)
  }
  note('xodimlar (nom, kirish, parol)', users.length)

  // ── 2. Tashkilotlar ────────────────────────────────────────────────────────
  const ents = await q(tx, `SELECT id, name, stir, code, address, phone, "contactName", "contractNumber"
    FROM ${T('EkoHisobLegalEntity')} ORDER BY "createdAt", id`)
  const settings = await q(tx, `SELECT * FROM ${T('EkoHisobOrgSettings')} ORDER BY "orgId"`)
  const smsPhones = await q(tx, `SELECT DISTINCT phone FROM ${T('EkoHisobSmsLog')} WHERE phone IS NOT NULL`)

  const allStir = [...ents.map(e => e.stir), ...settings.map(s => s.orgStir)]
  const stirMap = buildValueMap(allStir, (n) => fakeStir(n), isMaskedStir, maxMaskedStirN(allStir) + 1)

  const allPhones = [...ents.map(e => e.phone), ...settings.map(s => s.contactPhone), ...settings.map(s => s.orgPhone),
    ...smsPhones.map(p => p.phone)] as Array<string | null>
  let maxPhoneN = 0
  for (const p of allPhones) if (isMaskedPhone(p)) maxPhoneN = Math.max(maxPhoneN, Number(String(p).slice(-4)))
  const keyOf = (p: string) => phoneKey(p) ?? p
  const phoneN = buildValueMap(allPhones.filter((p): p is string => !!p).map(keyOf), (n) => String(n),
    (k) => isMaskedPhone('998' + k), maxPhoneN + 1)
  const newPhone = (p: string | null): string | null => {
    if (!p) return p
    if (isMaskedPhone(p)) return p
    return fakePhone(Number(phoneN.get(keyOf(p)) ?? 0), p.trim().startsWith('+'))
  }

  const eUp: Array<[string, string, string | null, string | null, string | null, string | null, string | null, string | null]> = []
  const entityName = new Map<string, string>()
  ents.forEach((e, i) => {
    const n = i + 1
    const keepRe = (v: string | null, re: RegExp) => (v == null || v === '' || re.test(v))
    eUp.push([
      e.id,
      isMaskedName(e.name, 'Tashkilot') ? e.name : orgName(n),
      e.stir && !isMaskedStir(e.stir) ? (stirMap.get(e.stir) ?? null) : e.stir,
      keepRe(e.code, /^K-\d+$/) ? e.code : entityCode(n),
      keepRe(e.address, /^Manzil \d+$/) ? e.address : addressText(n),
      newPhone(e.phone),
      keepRe(e.contactName, /^Kontakt \d+$/) ? e.contactName : contactName(n),
      keepRe(e.contractNumber, /^SH-\d+$/) ? e.contractNumber : contractNo(n),
    ])
    entityName.set(e.id, eUp[eUp.length - 1][1])
  })
  for (const part of chunk(eUp, BATCH)) {
    await x(tx, `UPDATE ${T('EkoHisobLegalEntity')} t SET name = v.name, stir = v.stir, code = v.code, address = v.address,
        phone = v.phone, "contactName" = v.cn, "contractNumber" = v.cno
      FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
        AS v(id, name, stir, code, address, phone, cn, cno) WHERE t.id = v.id`,
      ...[0, 1, 2, 3, 4, 5, 6, 7].map(c => part.map(r => r[c])))
  }
  note('tashkilotlar (nom, STIR, manzil, telefon, kontakt, shartnoma)', ents.length)

  // ── 3. Telegram ulanishlari va bir martalik kodlar ─────────────────────────
  note("Telegram ulanishlari o'chirildi", await x(tx, `DELETE FROM ${T('EkoHisobBotLink')}`))
  note("bog'lash kodlari o'chirildi", await x(tx, `DELETE FROM ${T('EkoHisobLinkToken')}`))

  // ── 4. Korxona sozlamalari ─────────────────────────────────────────────────
  for (let i = 0; i < settings.length; i++) {
    const s = settings[i]
    const n = i + 1
    await x(tx, `UPDATE ${T('EkoHisobOrgSettings')} SET "contactPhone" = $2, "orgOfficialName" = $3, "orgStir" = $4,
        "orgAddress" = $5, "orgPhone" = $6, "orgBankAccount" = $7, "orgBankName" = $8, "orgMfo" = $9,
        "orgDirector" = $10, "orgAccountant" = $11 WHERE "orgId" = $1`,
      s.orgId, newPhone(s.contactPhone),
      s.orgOfficialName ? providerName(n) : s.orgOfficialName,
      s.orgStir && !isMaskedStir(s.orgStir) ? (stirMap.get(s.orgStir) ?? null) : s.orgStir,
      s.orgAddress ? addressText(n) : s.orgAddress, newPhone(s.orgPhone),
      s.orgBankAccount ? bankAccount(n) : s.orgBankAccount, s.orgBankName ? 'Bank' : s.orgBankName,
      s.orgMfo ? '00000' : s.orgMfo, s.orgDirector ? 'Direktor' : s.orgDirector,
      s.orgAccountant ? 'Buxgalter' : s.orgAccountant)
  }
  note('korxona rekvizitlari', settings.length)

  // ── 5. SMS jurnali ─────────────────────────────────────────────────────────
  const pOld: string[] = [], pNew: string[] = []
  for (const r of smsPhones) {
    const nv = newPhone(r.phone)
    if (nv && nv !== r.phone) { pOld.push(r.phone); pNew.push(nv) }
  }
  let smsPhoneRows = 0
  for (const part of chunk(pOld.map((o, i) => [o, pNew[i]]), BATCH)) {
    smsPhoneRows += await x(tx, `UPDATE ${T('EkoHisobSmsLog')} l SET phone = m.nv
      FROM unnest($1::text[], $2::text[]) AS m(ov, nv) WHERE l.phone = m.ov`, part.map(p => p[0]), part.map(p => p[1]))
  }
  note('SMS jurnali: telefon', smsPhoneRows)
  note('SMS jurnali: matn', await x(tx, `UPDATE ${T('EkoHisobSmsLog')} SET message = $1 WHERE message <> $1`, MASK_TEXT))

  // ── 6. Foydalanuvchi nomi / nishon nomi ko'chirilgan joylar ────────────────
  const nameFrom = async (model: string, col: string, idCol: string) => {
    const a = await x(tx, `UPDATE ${T(model)} a SET "${col}" = u."fullName" FROM ${T('EkoHisobUser')} u
      WHERE a."${idCol}" = u.id AND a."${col}" <> u."fullName"`)
    const b = await x(tx, `UPDATE ${T(model)} a SET "${col}" = 'Xodim' WHERE a."${col}" <> 'Xodim' AND a."${col}" !~ '^Xodim [0-9]+$'
      AND NOT EXISTS (SELECT 1 FROM ${T('EkoHisobUser')} u WHERE u.id = a."${idCol}")`)
    note(`${model}.${col}`, a + b)
  }
  await nameFrom('EkoHisobAuditLog', 'userName', 'userId')
  await nameFrom('EkoHisobAiLog', 'userName', 'userId')
  await nameFrom('EkoHisobImportBatch', 'userName', 'userId')
  await nameFrom('EkoHisobInsightDismissal', 'createdByName', 'createdBy')
  await nameFrom('EkoHisobInsightVerdict', 'createdByName', 'createdBy')

  // Audit nishon nomi: avval hammasi niqoblanadi, so'ng tashkilot/xodim nomlari yangi (sun'iy) nom bilan tiklanadi.
  await x(tx, `UPDATE ${T('EkoHisobAuditLog')} SET "targetName" = $1 WHERE "targetName" IS NOT NULL AND "targetName" <> '' AND "targetName" <> $1`, MASK_TEXT)
  const t1 = await x(tx, `UPDATE ${T('EkoHisobAuditLog')} a SET "targetName" = e.name FROM ${T('EkoHisobLegalEntity')} e
    WHERE a."targetType" = 'entity' AND a."targetId" = e.id AND a."targetName" IS NOT NULL AND a."targetName" <> ''`)
  const t2 = await x(tx, `UPDATE ${T('EkoHisobAuditLog')} a SET "targetName" = u."fullName" FROM ${T('EkoHisobUser')} u
    WHERE a."targetType" = 'user' AND a."targetId" = u.id AND a."targetName" IS NOT NULL AND a."targetName" <> ''`)
  note('AuditLog.targetName (tashkilot/xodim nomi tiklandi)', t1 + t2)

  // Qora ro'yxat va import fayl nomlari: tartib raqami bilan.
  await x(tx, `UPDATE ${T('EkoHisobBlacklist')} SET "govOrgName" = 'Davlat organi' WHERE "govOrgName" IS NOT NULL AND "govOrgName" <> '' AND "govOrgName" <> 'Davlat organi'`)
  const bl = await q(tx, `SELECT id, "govCaseId" FROM ${T('EkoHisobBlacklist')} WHERE "govCaseId" IS NOT NULL AND "govCaseId" <> '' AND "govCaseId" !~ '^ISH-[0-9]+$' ORDER BY id`)
  let blMax = Number((await q(tx, `SELECT COALESCE(MAX(substring("govCaseId" from 5)::int), 0) AS m FROM ${T('EkoHisobBlacklist')} WHERE "govCaseId" ~ '^ISH-[0-9]+$'`))[0].m)
  for (const r of bl) await x(tx, `UPDATE ${T('EkoHisobBlacklist')} SET "govCaseId" = $2 WHERE id = $1`, r.id, caseNo(++blMax))
  const imp = await q(tx, `SELECT id FROM ${T('EkoHisobImportBatch')} WHERE "fileName" IS NOT NULL AND "fileName" !~ '^import-[0-9]+\\.xlsx$' ORDER BY id`)
  let impMax = Number((await q(tx, `SELECT COALESCE(MAX(substring("fileName" from 8 for length("fileName") - 12)::int), 0) AS m FROM ${T('EkoHisobImportBatch')} WHERE "fileName" ~ '^import-[0-9]+\\.xlsx$'`))[0].m)
  for (const r of imp) await x(tx, `UPDATE ${T('EkoHisobImportBatch')} SET "fileName" = $2 WHERE id = $1`, r.id, `import-${++impMax}.xlsx`)
  note("qora ro'yxat ishi, import fayl nomlari", bl.length + imp.length)

  // ── 7. Siyosat bo'yicha umumiy ustunlar: text / null / digits / json ───────
  for (const [model, fields] of Object.entries(FIELD_POLICY)) {
    const pk = PRIMARY_KEY[model] ?? 'id'
    for (const [col, kind] of Object.entries(fields)) {
      if (kind === 'text') {
        note(`${model}.${col} → matn niqobi`, await x(tx, `UPDATE ${T(model)} SET "${col}" = $1 WHERE "${col}" IS NOT NULL AND "${col}" <> '' AND "${col}" <> $1`, MASK_TEXT))
      } else if (kind === 'null') {
        note(`${model}.${col} → NULL`, await x(tx, `UPDATE ${T(model)} SET "${col}" = NULL WHERE "${col}" IS NOT NULL`))
      } else if (kind === 'digits') {
        const rows = await q(tx, `SELECT "${pk}" AS pk, "${col}" AS v FROM ${T(model)} WHERE "${col}" IS NOT NULL AND "${col}" <> ''`)
        const changed = rows.filter(r => maskDigits(r.v) !== r.v)
        for (const part of chunk(changed, BATCH)) {
          await x(tx, `UPDATE ${T(model)} t SET "${col}" = m.nv FROM unnest($1::text[], $2::text[]) AS m(pk, nv) WHERE t."${pk}" = m.pk`,
            part.map(r => r.pk), part.map(r => maskDigits(r.v)))
        }
        note(`${model}.${col} → raqam/email niqobi`, changed.length)
      } else if (kind === 'json') {
        const rows = await q(tx, `SELECT "${pk}" AS pk, "${col}"::text AS v FROM ${T(model)} WHERE "${col}" IS NOT NULL`)
        const changed: Array<{ pk: string; nv: string }> = []
        for (const r of rows) {
          const nv = JSON.stringify(maskJson(JSON.parse(r.v)))
          if (JSON.stringify(JSON.parse(r.v)) !== nv) changed.push({ pk: r.pk, nv })
        }
        for (const part of chunk(changed, BATCH)) {
          await x(tx, `UPDATE ${T(model)} t SET "${col}" = m.nv::jsonb FROM unnest($1::text[], $2::text[]) AS m(pk, nv) WHERE t."${pk}" = m.pk`,
            part.map(r => r.pk), part.map(r => r.nv))
        }
        note(`${model}.${col} → JSON niqobi`, changed.length)
      }
    }
  }

  // Kirish nomlari jadvali uchun: har rolning birinchi 3 faol (ko'zgu bo'lmagan) xodimi.
  const logins = (await q(tx, `SELECT email, role FROM (
      SELECT email, role, row_number() OVER (PARTITION BY role ORDER BY email) AS rn
      FROM ${T('EkoHisobUser')} WHERE "isActive" AND NOT "isMirror") s WHERE rn <= 3 ORDER BY role, email`))
    .map(r => `${r.role.padEnd(11)} ${r.email}`)
  return { logins }
}

async function run() {
  console.log(APPLY ? '▶ HAQIQIY rejim (--yes): o\'zgarishlar saqlanadi' : '▶ DRY-RUN: hammasi bajariladi, oxirida BEKOR qilinadi (saqlash uchun --yes)')
  let logins: string[] = []
  try {
    await prisma.$transaction(async (tx) => {
      const r = await main(tx)
      logins = r.logins
      if (!APPLY) throw new DryRun()
    }, { timeout: 30 * 60 * 1000, maxWait: 60_000 })
  } catch (e) {
    if (!(e instanceof DryRun)) {
      console.error('❌ Xato — hech narsa saqlanmadi:', (e as Error).message)
      await prisma.$disconnect()
      process.exit(1)
    }
  }
  console.log('\nNatija (satrlar soni):')
  for (const [what, n] of report) console.log(`  ${String(n).padStart(8)}  ${what}`)
  if (APPLY) {
    console.log('\n✅ Saqlandi.')
    console.log(`\nStaging paroli (hamma xodim uchun, faqat shu yerda ko'rsatiladi): ${PASSWORD}`)
    console.log('Kirish nomlari (har rolning dastlabki 3 tasi):')
    for (const l of logins) console.log('  ' + l)
  } else {
    console.log('\nDRY-RUN tugadi: bazada hech narsa o\'zgarmadi. Saqlash: --yes')
  }
  await prisma.$disconnect()
}

run().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1) })
