// EkoHisob pul yaxlitligi tekshiruvi — servis (SQL + saqlash + egaga xabar).
//
// Baholash mantiqi `lib/integrity.ts` da (sof, testlangan). Bu yerda:
//  - korxona bo'yicha AGREGAT so'rovlar (butun jadval xotiraga olinmaydi; har tekshiruvda ≤ ROW_CAP qator);
//  - D tekshiruvi: deterministik ≤ 200 tashkilot, uch manba (SQL / pure / akt) — farq chiqsa ~2 s dan keyin qayta;
//  - natijani `ekohisob_integrity_runs` ga saqlash (ism/telefon SAQLANMAYDI), 90 kundan eskilarini tozalash;
//  - egaga (ops kanal) kechasi BITTA xabar.
//
// HECH NARSA avtomatik tuzatilmaydi. Har so'rov `orgId` bilan cheklangan (tenant izolyatsiyasi).

import { randomUUID } from 'crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../lib/prisma'
import { alertDigest } from '../../../lib/opsAlert'
import { getEntityBalance, talonPaidPart } from '../lib/debtMath'
import {
  ALL_CHECKS,
  buildIntegrityDigest,
  checkAbsurdAmounts,
  checkChargePaid,
  checkChargeStatus,
  checkDebtTriangle,
  checkPaymentWithoutCharge,
  checkReceiptGroups,
  checkReceiptNumbers,
  checkTalonPaidWithoutPayment,
  checkTalonState,
  pickSample,
  summarize,
  type DebtTriangleRow,
  type IntegrityCheck,
  type IntegrityFinding,
  type IntegrityRunStatus,
} from '../lib/integrity'
import { buildReconciliation } from '../lib/reconciliation'
import { queryEntityDebts } from '../lib/reportQueries'
import { todayUz } from '../lib/uzt'
import { safeErrorText } from './ekoJobs'
import { MAX_PAYMENT } from './paymentService'
import { loadReconciliationDocs } from './reconciliationLoader'

/** Har tekshiruv uchun xotiraga olinadigan qatorlar chegarasi (aniq jami `COUNT(*) OVER()` bilan olinadi). */
const ROW_CAP = 2000
/** D: har korxonadan tekshiriladigan tashkilotlar soni. */
const D_SAMPLE_SIZE = 200
/** D: farq chiqsa — to'lov shu orada yozilgan bo'lishi mumkin: shuncha kutib qayta tekshiramiz. */
const D_RECHECK_DELAY_MS = 2000
/** Natijalarni saqlash muddati. */
const RETENTION_DAYS = 90

const n = (v: unknown): number => Number(v ?? 0)

type Totals = Partial<Record<IntegrityCheck, number>>

interface Collected {
  findings: IntegrityFinding[]
  /** SQL'dagi aniq jami (qatorlar ROW_CAP bilan cheklangan bo'lsa) */
  totals?: Totals
}

export interface IntegrityRunResult {
  runId: string
  orgId: string
  startedAt: Date
  finishedAt: Date
  status: IntegrityRunStatus
  counts: Record<IntegrityCheck, number>
  sample: IntegrityFinding[]
  error: string | null
}

export interface RunOptions {
  /** bir kechalik barcha korxonalarni bog'lovchi id */
  runId?: string
  /** test uchun */
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

// ───────────────────────────── A1 / A2 / A3 ─────────────────────────────

async function collectChargePaid(orgId: string): Promise<Collected> {
  const rows = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT c."id" AS "chargeId", c."entityId", c."month",
           c."paidAmount"::bigint AS "paidAmount",
           COALESCE(s."sum", 0)::bigint AS "paymentsSum",
           e."billingMode",
           (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_charges" c
      JOIN "ekohisob_legal_entities" e ON e."id" = c."entityId" AND e."orgId" = ${orgId}
      LEFT JOIN (
        SELECT p."entityId", p."month", SUM(p."amount")::bigint AS "sum"
          FROM "ekohisob_payments" p
          JOIN "ekohisob_legal_entities" pe ON pe."id" = p."entityId" AND pe."orgId" = ${orgId}
         GROUP BY p."entityId", p."month"
      ) s ON s."entityId" = c."entityId" AND s."month" = c."month"
     WHERE c."paidAmount" <> COALESCE(s."sum", 0)
     ORDER BY c."entityId", c."month"
     LIMIT ${ROW_CAP}`)
  return {
    findings: checkChargePaid(orgId, rows.map(r => ({
      chargeId: r.chargeId, entityId: r.entityId, month: r.month,
      paidAmount: n(r.paidAmount), paymentsSum: n(r.paymentsSum), billingMode: r.billingMode,
    }))),
    totals: { charge_paid_mismatch: n(rows[0]?.total) },
  }
}

async function collectPaymentWithoutCharge(orgId: string): Promise<Collected> {
  const rows = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT p."entityId", p."month", SUM(p."amount")::bigint AS "paymentsSum", e."billingMode",
           (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_payments" p
      JOIN "ekohisob_legal_entities" e
        ON e."id" = p."entityId" AND e."orgId" = ${orgId} AND e."billingMode" = 'monthly_fixed'
     WHERE NOT EXISTS (
       SELECT 1 FROM "ekohisob_charges" c WHERE c."entityId" = p."entityId" AND c."month" = p."month"
     )
     GROUP BY p."entityId", p."month", e."billingMode"
    HAVING SUM(p."amount") > 0
     ORDER BY p."entityId", p."month"
     LIMIT ${ROW_CAP}`)
  return {
    findings: checkPaymentWithoutCharge(orgId, rows.map(r => ({
      entityId: r.entityId, month: r.month, paymentsSum: n(r.paymentsSum), hasCharge: false, billingMode: r.billingMode,
    }))),
    totals: { payment_without_charge: n(rows[0]?.total) },
  }
}

async function collectChargeStatus(orgId: string): Promise<Collected> {
  // Oldindan filtr `chargeRowStatus` bilan bir xil: paid <= 0 → open; paid < expected → partial; aks holda paid.
  const rows = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT c."id" AS "chargeId", c."entityId", c."month",
           c."expectedAmount"::bigint AS "expectedAmount", c."paidAmount"::bigint AS "paidAmount", c."status",
           (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_charges" c
      JOIN "ekohisob_legal_entities" e ON e."id" = c."entityId" AND e."orgId" = ${orgId}
     WHERE c."status" <> CASE WHEN c."paidAmount" <= 0 THEN 'open'
                              WHEN c."paidAmount" < c."expectedAmount" THEN 'partial'
                              ELSE 'paid' END
     ORDER BY c."entityId", c."month"
     LIMIT ${ROW_CAP}`)
  return {
    findings: checkChargeStatus(orgId, rows.map(r => ({
      chargeId: r.chargeId, entityId: r.entityId, month: r.month,
      expectedAmount: n(r.expectedAmount), paidAmount: n(r.paidAmount), status: r.status,
    }))),
    totals: { charge_status_mismatch: n(rows[0]?.total) },
  }
}

// ───────────────────────────── B1 / B2 ─────────────────────────────

async function collectTalonState(orgId: string): Promise<Collected> {
  const rows = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT t."id" AS "talonId", t."entityId", to_char(t."date", 'YYYY-MM-DD') AS "date",
           t."amount", t."paid", t."paidAmount", (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_talons" t
     WHERE t."orgId" = ${orgId}
       AND (t."paidAmount" < 0
            OR t."paidAmount" > t."amount"
            OR (t."paid" = false AND t."amount" > 0 AND t."paidAmount" >= t."amount"))
     ORDER BY t."entityId", t."date", t."id"
     LIMIT ${ROW_CAP}`)
  return {
    findings: checkTalonState(orgId, rows.map(r => ({
      talonId: r.talonId, entityId: r.entityId, date: r.date,
      amount: n(r.amount), paid: Boolean(r.paid), paidAmount: n(r.paidAmount),
    }))),
    totals: { talon_state: n(rows[0]?.total) },
  }
}

async function collectTalonPaid(orgId: string): Promise<Collected> {
  // talonPaidPart: paid=true → to'liq summa; aks holda min(amount, paidAmount), manfiy emas (debtMath bilan bir xil)
  const rows = await prisma.$queryRaw<any[]>(Prisma.sql`
    WITH tl AS (
      SELECT t."entityId", to_char(t."date", 'YYYY-MM') AS "month",
             SUM(CASE WHEN t."paid" THEN GREATEST(t."amount", 0)
                      ELSE LEAST(GREATEST(t."amount", 0), GREATEST(t."paidAmount", 0)) END)::bigint AS "talonPaid"
        FROM "ekohisob_talons" t
       WHERE t."orgId" = ${orgId}
       GROUP BY t."entityId", to_char(t."date", 'YYYY-MM')
    ), py AS (
      SELECT p."entityId", p."month", SUM(p."amount")::bigint AS "paymentsSum"
        FROM "ekohisob_payments" p
        JOIN "ekohisob_legal_entities" e ON e."id" = p."entityId" AND e."orgId" = ${orgId}
       GROUP BY p."entityId", p."month"
    )
    SELECT tl."entityId", tl."month", tl."talonPaid",
           COALESCE(py."paymentsSum", 0)::bigint AS "paymentsSum", (COUNT(*) OVER())::int AS "total"
      FROM tl
      LEFT JOIN py ON py."entityId" = tl."entityId" AND py."month" = tl."month"
     WHERE tl."talonPaid" > COALESCE(py."paymentsSum", 0)
     ORDER BY tl."entityId", tl."month"
     LIMIT ${ROW_CAP}`)
  return {
    findings: checkTalonPaidWithoutPayment(orgId, rows.map(r => ({
      entityId: r.entityId, month: r.month, talonPaid: n(r.talonPaid), paymentsSum: n(r.paymentsSum),
    }))),
    totals: { talon_paid_without_payment: n(rows[0]?.total) },
  }
}

// ───────────────────────────── C ─────────────────────────────

async function collectReceiptGroups(orgId: string): Promise<Collected> {
  const sinceRows = await prisma.$queryRaw<{ since: Date | null }[]>(Prisma.sql`
    SELECT MIN("issuedAt") AS "since" FROM "ekohisob_receipts" WHERE "orgId" = ${orgId}`)
  const receiptsSince = sinceRows[0]?.since ?? null

  // Guruh: payment.groupId, bo'lmasa to'lovning o'zi (eski yozuvlar). BEKOR QILINGAN kvitansiyalar
  // `liveCount`/`liveSum`ga kirmaydi. Kvitansiya joriy etilishidan oldingi (backfill bo'lmagan) kvitansiyasiz
  // to'lovlar oldindan filtrlanadi — lib/integrity.checkReceiptGroups ham shu qoidani qo'llaydi.
  const groups = await prisma.$queryRaw<any[]>(Prisma.sql`
    WITH g AS (
      SELECT COALESCE(p."groupId", p."id") AS "groupId",
             MIN(p."entityId") AS "entityId",
             (COUNT(DISTINCT p."entityId"))::int AS "entities",
             (COUNT(*))::int AS "payments",
             SUM(p."amount")::bigint AS "total",
             (COUNT(r."id") FILTER (WHERE r."voidedAt" IS NULL))::int AS "liveCount",
             COALESCE(SUM(r."amount") FILTER (WHERE r."voidedAt" IS NULL), 0)::bigint AS "liveSum",
             (COUNT(r."id") FILTER (WHERE r."voidedAt" IS NOT NULL))::int AS "voidedCount",
             (COUNT(r."id") FILTER (WHERE r."voidedAt" IS NULL
                                      AND (r."entityId" <> p."entityId" OR r."orgId" <> e."orgId")))::int AS "wrongRef",
             MIN(p."paidAt") AS "firstPaidAt",
             MIN(r."id") FILTER (WHERE r."voidedAt" IS NULL) AS "receiptRef"
        FROM "ekohisob_payments" p
        JOIN "ekohisob_legal_entities" e ON e."id" = p."entityId" AND e."orgId" = ${orgId}
        LEFT JOIN "ekohisob_receipts" r ON r."paymentId" = p."id"
       GROUP BY COALESCE(p."groupId", p."id")
    )
    SELECT g.*, (COUNT(*) OVER())::int AS "totalRows"
      FROM g
     WHERE (g."liveCount" = 0
            AND g."firstPaidAt" >= (SELECT MIN(r2."issuedAt") FROM "ekohisob_receipts" r2 WHERE r2."orgId" = ${orgId}))
        OR g."liveCount" > 1
        OR (g."liveCount" >= 1 AND g."liveSum" <> g."total")
        OR g."wrongRef" > 0
        OR g."entities" > 1
     ORDER BY g."entityId", g."groupId"
     LIMIT ${ROW_CAP}`)

  const orphans = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT r."id" AS "receiptId", r."entityId", r."receiptNumber", r."amount", (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_receipts" r
     WHERE r."orgId" = ${orgId} AND r."voidedAt" IS NULL AND r."paymentId" IS NULL
     ORDER BY r."issuedAt", r."id"
     LIMIT ${ROW_CAP}`)

  const findings = checkReceiptGroups(
    orgId,
    groups.map(r => ({
      groupId: r.groupId, entityId: r.entityId, entities: n(r.entities), payments: n(r.payments),
      total: n(r.total), liveCount: n(r.liveCount), liveSum: n(r.liveSum), voidedCount: n(r.voidedCount),
      wrongRef: n(r.wrongRef), firstPaidAt: r.firstPaidAt ?? null, receiptRef: r.receiptRef ?? null,
    })),
    orphans.map(r => ({
      receiptId: r.receiptId, entityId: r.entityId, receiptNumber: String(r.receiptNumber), amount: n(r.amount),
    })),
    receiptsSince,
  )
  return { findings, totals: { receipt_group: n(groups[0]?.totalRows) + n(orphans[0]?.total) } }
}

// ───────────────────────────── D ─────────────────────────────

/** Berilgan tashkilotlar uchun uchala manbadan (SQL, pure, akt sverka) qarz/avans raqamlarini yig'adi. */
async function buildTriangleRows(
  orgId: string,
  entities: { id: string; billingMode: string }[],
): Promise<DebtTriangleRow[]> {
  if (entities.length === 0) return []
  const [docs, sqlDebts] = await Promise.all([
    loadReconciliationDocs(orgId, entities),
    queryEntityDebts(entities.map(e => e.id), orgId),
  ])

  return entities.map(e => {
    const d = docs.get(e.id)!
    const s = sqlDebts.get(e.id)
    // pure: aynan DR_CTE qanday chaqirsa shunday — payments BERILMAYDI (monthly_fixed: charge.paidAmount; talon: talon qismi)
    const bal = getEntityBalance({ billingMode: e.billingMode, charges: d.charges, talons: d.talons })
    // akt: controllers/reconciliation.ts bilan bir xil kirish (hujjatlar loadReconciliationDocs'dan)
    const rec = buildReconciliation({
      billingMode: e.billingMode,
      charges: d.charges.map(c => ({ month: c.month, expectedAmount: c.expectedAmount })),
      talons: d.talons.map(t => ({ date: t.date, amount: t.amount, volume: t.volume, note: t.note })),
      payments: d.payments.map(p => ({
        paidAt: p.paidAt, amount: p.amount, month: p.month, note: p.note, receiptNumber: p.receiptNumber,
      })),
    })
    return {
      entityId: e.id,
      billingMode: e.billingMode,
      sql: { debt: s?.debt ?? 0, advance: s?.advance ?? 0 },
      pure: { debt: bal.totalDebt, advance: bal.advance },
      akt: { debt: rec.closingDebt, advance: rec.closingAdvance },
      paymentsTotal: d.payments.reduce((sum, p) => sum + p.amount, 0),
      talonPaidTotal: d.talons.reduce((sum, t) => sum + talonPaidPart(t), 0),
    }
  })
}

async function collectDebtTriangle(orgId: string, sleep: (ms: number) => Promise<void>): Promise<Collected> {
  // Faqat monthly_fixed va talon; hisobi, talon yoki to'lovi borlar.
  const cands = await prisma.$queryRaw<{ id: string; billingMode: string }[]>(Prisma.sql`
    SELECT e."id", e."billingMode"
      FROM "ekohisob_legal_entities" e
     WHERE e."orgId" = ${orgId}
       AND e."billingMode" IN ('monthly_fixed', 'talon')
       AND (EXISTS (SELECT 1 FROM "ekohisob_charges" c WHERE c."entityId" = e."id")
         OR EXISTS (SELECT 1 FROM "ekohisob_talons" t WHERE t."entityId" = e."id")
         OR EXISTS (SELECT 1 FROM "ekohisob_payments" p WHERE p."entityId" = e."id"))`)
  const modeById = new Map(cands.map(c => [c.id, c.billingMode]))
  const picked = pickSample(cands.map(c => c.id), todayUz(), D_SAMPLE_SIZE)
    .map(id => ({ id, billingMode: modeById.get(id)! }))

  const flagged = checkDebtTriangle(orgId, await buildTriangleRows(orgId, picked))
  if (flagged.length === 0) return { findings: [] }

  // To'lov tekshiruv paytida yozilgan bo'lishi mumkin (uch manba turli lahzada o'qiladi): faqat farq chiqqanlarni
  // biroz kutib qayta hisoblaymiz va FAQAT hali ham farq qilayotganlarini qoldiramiz.
  await sleep(D_RECHECK_DELAY_MS)
  const again = flagged
    .map(f => ({ id: f.entityId!, billingMode: modeById.get(f.entityId!)! }))
  return { findings: checkDebtTriangle(orgId, await buildTriangleRows(orgId, again)) }
}

// ───────────────────────────── E ─────────────────────────────

/** `lib/receiptNumber.parseReceiptNumber` bilan bir xil shakl (POSIX regex; bog'langan parametr sifatida beriladi). */
const RECEIPT_RE = '^EKO-[0-9]{4}-[0-9]{1,8}$'

async function collectReceiptNumbers(orgId: string): Promise<Collected> {
  // O'qilmaydigan raqamlar (yoki 0 raqami): parseReceiptNumber bilan bir xil shakl.
  const bad = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT r."id" AS "receiptId", r."receiptNumber" AS "number", (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_receipts" r
     WHERE r."orgId" = ${orgId}
       AND (upper(btrim(r."receiptNumber")) !~ ${RECEIPT_RE}
            OR substring(upper(btrim(r."receiptNumber")) from '^EKO-[0-9]{4}-([0-9]{1,8})$')::bigint < 1)
     ORDER BY r."issuedAt", r."id"
     LIMIT 20`)

  // Yil bo'yicha: noyob raqamlar soni va eng kattasi. Raqam har yil 1 dan boshlanadi (receiptNumber.ts).
  const years = await prisma.$queryRaw<any[]>(Prisma.sql`
    WITH x AS (
      SELECT substring(upper(btrim(r."receiptNumber")) from '^EKO-([0-9]{4})-[0-9]{1,8}$')::int AS yr,
             substring(upper(btrim(r."receiptNumber")) from '^EKO-[0-9]{4}-([0-9]{1,8})$')::bigint AS num
        FROM "ekohisob_receipts" r
       WHERE r."orgId" = ${orgId}
         AND upper(btrim(r."receiptNumber")) ~ ${RECEIPT_RE}
    )
    SELECT yr AS "year", (COUNT(DISTINCT num))::int AS "count", MAX(num)::bigint AS "max"
      FROM x WHERE num >= 1 GROUP BY yr ORDER BY yr`)

  const yearInputs: { year: number; count: number; max: number; present: number[] | null }[] = []
  let missingTotal = 0
  for (const y of years) {
    const count = n(y.count)
    const max = n(y.max)
    let present: number[] | null = null
    if (count < max) {
      const nums = await prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT DISTINCT substring(upper(btrim(r."receiptNumber")) from '^EKO-[0-9]{4}-([0-9]{1,8})$')::bigint AS "num"
          FROM "ekohisob_receipts" r
         WHERE r."orgId" = ${orgId}
           AND upper(btrim(r."receiptNumber")) ~ ${RECEIPT_RE}
           AND substring(upper(btrim(r."receiptNumber")) from '^EKO-([0-9]{4})-[0-9]{1,8}$')::int = ${n(y.year)}`)
      present = nums.map(r => n(r.num))
      missingTotal += max - count
    }
    yearInputs.push({ year: n(y.year), count, max, present })
  }

  const findings = checkReceiptNumbers(orgId, {
    unparsable: bad.map(r => ({ receiptId: r.receiptId, number: String(r.number) })),
    years: yearInputs,
  })
  return { findings, totals: { receipt_number_gap: n(bad[0]?.total) + missingTotal } }
}

// ───────────────────────────── F ─────────────────────────────

async function collectAbsurd(orgId: string): Promise<Collected> {
  const pays = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT p."id", p."entityId", p."month", p."amount", (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_payments" p
      JOIN "ekohisob_legal_entities" e ON e."id" = p."entityId" AND e."orgId" = ${orgId}
     WHERE p."amount" <= 0 OR p."amount" > ${MAX_PAYMENT}
     ORDER BY p."entityId", p."month", p."id"
     LIMIT ${ROW_CAP}`)
  const chs = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT c."id", c."entityId", c."month", c."expectedAmount", (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_charges" c
      JOIN "ekohisob_legal_entities" e ON e."id" = c."entityId" AND e."orgId" = ${orgId}
     WHERE c."expectedAmount" < 0
     ORDER BY c."entityId", c."month"
     LIMIT ${ROW_CAP}`)
  const tls = await prisma.$queryRaw<any[]>(Prisma.sql`
    SELECT t."id", t."entityId", to_char(t."date", 'YYYY-MM-DD') AS "date", t."amount", (COUNT(*) OVER())::int AS "total"
      FROM "ekohisob_talons" t
     WHERE t."orgId" = ${orgId} AND t."amount" < 0
     ORDER BY t."entityId", t."date", t."id"
     LIMIT ${ROW_CAP}`)

  return {
    findings: checkAbsurdAmounts(orgId, {
      payments: pays.map(r => ({ id: r.id, entityId: r.entityId, month: r.month, amount: n(r.amount) })),
      charges: chs.map(r => ({ id: r.id, entityId: r.entityId, month: r.month, expectedAmount: n(r.expectedAmount) })),
      talons: tls.map(r => ({ id: r.id, entityId: r.entityId, date: r.date, amount: n(r.amount) })),
    }, MAX_PAYMENT),
    totals: { absurd_amount: n(pays[0]?.total) + n(chs[0]?.total) + n(tls[0]?.total) },
  }
}

// ───────────────────────────── Ishga tushirish ─────────────────────────────

function mergeTotals(parts: Collected[]): Totals {
  const out: Totals = {}
  for (const p of parts) {
    for (const c of ALL_CHECKS) {
      const t = p.totals?.[c]
      if (typeof t === 'number') out[c] = (out[c] ?? 0) + t
    }
  }
  return out
}

/**
 * Bitta korxonani tekshiradi va natijani saqlaydi. Hech qachon throw qilmaydi: xato bo'lsa `status = 'error'`
 * qatori yoziladi (xato matni PII'siz, ≤ 500 belgi).
 */
export async function runIntegrityForOrg(orgId: string, opts: RunOptions = {}): Promise<IntegrityRunResult> {
  const runId = opts.runId ?? randomUUID()
  const sleep = opts.sleep ?? defaultSleep
  const startedAt = new Date()

  let status: IntegrityRunStatus = 'ok'
  let error: string | null = null
  let summary = summarize([])

  try {
    // Ketma-ket (parallel emas): bazaga ortiqcha yuk tushmasin.
    const parts: Collected[] = []
    parts.push(await collectChargePaid(orgId))
    parts.push(await collectPaymentWithoutCharge(orgId))
    parts.push(await collectChargeStatus(orgId))
    parts.push(await collectTalonState(orgId))
    parts.push(await collectTalonPaid(orgId))
    parts.push(await collectReceiptGroups(orgId))
    parts.push(await collectDebtTriangle(orgId, sleep))
    parts.push(await collectReceiptNumbers(orgId))
    parts.push(await collectAbsurd(orgId))

    summary = summarize(parts.flatMap(p => p.findings), mergeTotals(parts), 200)
    status = summary.total > 0 ? 'findings' : 'ok'
  } catch (e) {
    status = 'error'
    error = safeErrorText(e)
    console.error(`[Integrity] korxona ${orgId}: tekshiruv xato bilan tugadi — ${error}`)
  }

  const finishedAt = new Date()
  const result: IntegrityRunResult = {
    runId, orgId, startedAt, finishedAt, status,
    counts: summary.counts, sample: summary.sample, error,
  }

  try {
    await prisma.ekoHisobIntegrityRun.create({
      data: {
        runId, orgId, startedAt, finishedAt, status,
        counts: summary.counts as unknown as Prisma.InputJsonValue,
        sample: summary.sample as unknown as Prisma.InputJsonValue,
        error,
      },
    })
  } catch (e) {
    console.error(`[Integrity] korxona ${orgId}: natijani saqlab bo'lmadi — ${safeErrorText(e)}`)
  }
  return result
}

/** Saqlash muddati o'tgan natijalarni o'chiradi (FAQAT ekohisob_integrity_runs). */
export async function cleanupOldIntegrityRuns(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000)
  const r = await prisma.ekoHisobIntegrityRun.deleteMany({ where: { startedAt: { lt: cutoff } } })
  return r.count
}

/**
 * Cron: barcha korxonalarni ketma-ket tekshiradi, eski natijalarni tozalaydi, egaga BITTA xabar yuboradi.
 * Biror korxonada xato bo'lsa oxirida throw qiladi — `ekoJob` ishni qizil ("xato") deb belgilaydi.
 */
export async function runIntegrityAllOrgs(): Promise<void> {
  const runId = randomUUID()
  const orgs = await prisma.$queryRaw<{ orgId: string }[]>(Prisma.sql`
    SELECT DISTINCT "orgId" FROM "ekohisob_legal_entities" ORDER BY "orgId"`)

  const results: IntegrityRunResult[] = []
  for (const o of orgs) results.push(await runIntegrityForOrg(o.orgId, { runId }))

  try {
    await cleanupOldIntegrityRuns()
  } catch (e) {
    console.error(`[Integrity] eski natijalarni tozalab bo'lmadi — ${safeErrorText(e)}`)
  }

  const digest = buildIntegrityDigest(results)
  if (digest) alertDigest(digest)

  const failed = results.filter(r => r.status === 'error').length
  if (failed > 0) throw new Error(`${failed} ta korxonada pul yaxlitligi tekshiruvi xato bilan tugadi`)
}

/** Korxonaning oxirgi natijasi (tashkilot nomlarisiz — nomlar so'rov paytida qo'shiladi). */
export async function getLastIntegrityRun(orgId: string) {
  return prisma.ekoHisobIntegrityRun.findFirst({ where: { orgId }, orderBy: { startedAt: 'desc' } })
}
