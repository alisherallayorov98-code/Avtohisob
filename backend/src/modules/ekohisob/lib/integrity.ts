// EkoHisob pul yaxlitligi tekshiruvi — SOF mantiq (DB'siz, testlanadi).
//
// Servis (services/integrityService.ts) SQL'dan agregat qatorlarni oladi, bu fayl ularni baholab
// `IntegrityFinding[]` qaytaradi. Har funksiya shartni O'ZI qayta tekshiradi (SQL faqat hajmni kamaytiruvchi
// oldindan filtr) — shuning uchun "hammasi joyida" qatorlar topilma bermasligi testlanadi.
//
// QOIDA: to'lov yozuvi — haqiqat (controllers/charges.ts recalc ham charge.paidAmount'ni to'lovlardan tiklaydi).
// `expected` — to'lov yozuvlari asoslaydigan qiymat, `actual` — tizim ko'rsatayotgan qiymat.
// Hech narsa avtomatik tuzatilmaydi. `detail`da ism va telefon YO'Q (faqat raqam, oy, rejim, id).

import { createHash } from 'crypto'
import { chargeRowStatus, talonMonth } from './debtMath'
import { formatReceiptNumber } from './receiptNumber'

export type IntegrityCheck =
  | 'charge_paid_mismatch' // A1
  | 'payment_without_charge' // A2
  | 'charge_status_mismatch' // A3
  | 'talon_state' // B1
  | 'talon_paid_without_payment' // B2
  | 'receipt_group' // C
  | 'debt_triangle' // D
  | 'receipt_number_gap' // E
  | 'absurd_amount' // F

export type IntegritySeverity = 'money' | 'data'

export interface IntegrityFinding {
  check: IntegrityCheck
  severity: IntegritySeverity
  orgId: string
  entityId?: string
  month?: string
  /** payment / receipt / talon / charge id */
  ref?: string
  expected?: number
  actual?: number
  /** ism va telefon YO'Q */
  detail: string
}

/** Tartib: avval PUL tekshiruvlari (egaga eng muhimi), keyin ma'lumot tekshiruvlari. */
export const ALL_CHECKS: IntegrityCheck[] = [
  'charge_paid_mismatch',
  'payment_without_charge',
  'talon_state',
  'talon_paid_without_payment',
  'debt_triangle',
  'absurd_amount',
  'charge_status_mismatch',
  'receipt_group',
  'receipt_number_gap',
]

export const CHECK_SEVERITY: Record<IntegrityCheck, IntegritySeverity> = {
  charge_paid_mismatch: 'money',
  payment_without_charge: 'money',
  charge_status_mismatch: 'data',
  talon_state: 'money',
  talon_paid_without_payment: 'money',
  receipt_group: 'data',
  debt_triangle: 'money',
  receipt_number_gap: 'data',
  absurd_amount: 'money',
}

export const CHECK_LABELS: Record<IntegrityCheck, string> = {
  charge_paid_mismatch: "Hisobdagi to'langan summa to'lovlarga mos emas",
  payment_without_charge: "To'lov bor, lekin oylik hisob yo'q",
  charge_status_mismatch: 'Hisob holati summaga mos emas',
  talon_state: "Talonning to'lov holati noto'g'ri",
  talon_paid_without_payment: "Talon to'langan, lekin to'lov yozuvi yetarli emas",
  receipt_group: "Kvitansiya to'lov guruhiga mos emas",
  debt_triangle: 'Qarz manbalari bir-biriga mos emas',
  receipt_number_gap: 'Kvitansiya raqamida teshik yoki xato',
  absurd_amount: "G'ayritabiiy summa",
}

// ───────────────────────────── yordamchilar ─────────────────────────────

const MODE_LABEL: Record<string, string> = {
  monthly_fixed: 'belgilangan oylik',
  talon: 'talon',
  variable: "o'zgaruvchan",
}
const STATUS_LABEL: Record<string, string> = { open: 'ochiq', partial: 'qisman', paid: "to'langan" }

const modeText = (m: string) => MODE_LABEL[m] ?? m
const statusText = (s: string) => `"${s}" (${STATUS_LABEL[s] ?? s})`

/** 1200000 → "1 200 000 so'm" */
function som(n: number): string {
  const v = Math.round(Number(n) || 0)
  const sign = v < 0 ? '-' : ''
  return `${sign}${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so'm`
}

function make(
  check: IntegrityCheck,
  orgId: string,
  fields: Omit<IntegrityFinding, 'check' | 'severity' | 'orgId'>,
): IntegrityFinding {
  return { check, severity: CHECK_SEVERITY[check], orgId, ...fields }
}

// ───────────────────────────── A1 ─────────────────────────────

export interface ChargePaidRow {
  chargeId: string
  entityId: string
  month: string
  /** charge.paidAmount */
  paidAmount: number
  /** Σ to'lovlar (tashkilot, oy) */
  paymentsSum: number
  /** tashkilotning JORIY rejimi */
  billingMode: string
}

/** A1: charge.paidAmount ≠ Σ payments(tashkilot, oy). Barcha hisoblar uchun, rejimdan qat'i nazar. */
export function checkChargePaid(orgId: string, rows: ChargePaidRow[]): IntegrityFinding[] {
  const out: IntegrityFinding[] = []
  for (const r of rows) {
    if (r.paidAmount === r.paymentsSum) continue
    out.push(make('charge_paid_mismatch', orgId, {
      entityId: r.entityId, month: r.month, ref: r.chargeId,
      expected: r.paymentsSum, actual: r.paidAmount,
      detail: `Hisobda to'langan ${som(r.paidAmount)}, to'lov yozuvlari yig'indisi ${som(r.paymentsSum)}. `
        + `Tashkilotning joriy rejimi: ${modeText(r.billingMode)}.`,
    }))
  }
  return out
}

// ───────────────────────────── A2 ─────────────────────────────

export interface PaymentNoChargeRow {
  entityId: string
  month: string
  paymentsSum: number
  hasCharge: boolean
  billingMode: string
}

/** A2: monthly_fixed tashkilotning (tashkilot, oy) uchun to'lovi bor, lekin hisobi (charge) yo'q. */
export function checkPaymentWithoutCharge(orgId: string, rows: PaymentNoChargeRow[]): IntegrityFinding[] {
  const out: IntegrityFinding[] = []
  for (const r of rows) {
    if (r.billingMode !== 'monthly_fixed' || r.hasCharge || !(r.paymentsSum > 0)) continue
    out.push(make('payment_without_charge', orgId, {
      entityId: r.entityId, month: r.month, actual: r.paymentsSum,
      detail: `${r.month} oyi uchun ${som(r.paymentsSum)} to'lov bor, lekin shu oyga oylik hisob yaratilmagan.`,
    }))
  }
  return out
}

// ───────────────────────────── A3 ─────────────────────────────

export interface ChargeStatusRow {
  chargeId: string
  entityId: string
  month: string
  expectedAmount: number
  paidAmount: number
  status: string
}

/** A3: charge.status ≠ chargeRowStatus(expectedAmount, paidAmount). */
export function checkChargeStatus(orgId: string, rows: ChargeStatusRow[]): IntegrityFinding[] {
  const out: IntegrityFinding[] = []
  for (const r of rows) {
    const want = chargeRowStatus(r.expectedAmount, r.paidAmount)
    if (r.status === want) continue
    out.push(make('charge_status_mismatch', orgId, {
      entityId: r.entityId, month: r.month, ref: r.chargeId,
      expected: r.expectedAmount, actual: r.paidAmount,
      detail: `Hisob holati ${statusText(r.status)}, summalarga ko'ra ${statusText(want)} bo'lishi kerak.`,
    }))
  }
  return out
}

// ───────────────────────────── B1 ─────────────────────────────

export interface TalonStateRow {
  talonId: string
  entityId: string
  date: Date | string
  amount: number
  paid: boolean
  paidAmount: number
}

/** B1: paidAmount < 0 | paidAmount > amount | (paid=false && amount>0 && paidAmount >= amount). */
export function checkTalonState(orgId: string, rows: TalonStateRow[]): IntegrityFinding[] {
  const out: IntegrityFinding[] = []
  for (const r of rows) {
    let problem: string | null = null
    if (r.paidAmount < 0) problem = "to'langan summa manfiy"
    else if (r.paidAmount > r.amount) problem = "to'langan summa talon summasidan katta"
    else if (!r.paid && r.amount > 0 && r.paidAmount >= r.amount) problem = `to'liq to'langan (${som(r.paidAmount)}), lekin "to'langan" deb belgilanmagan`
    if (!problem) continue
    out.push(make('talon_state', orgId, {
      entityId: r.entityId, month: talonMonth(r.date) || undefined, ref: r.talonId,
      expected: r.amount, actual: r.paidAmount,
      detail: `Talon summasi ${som(r.amount)}, to'langan ${som(r.paidAmount)}: ${problem}.`,
    }))
  }
  return out
}

// ───────────────────────────── B2 ─────────────────────────────

export interface TalonPaidRow {
  entityId: string
  month: string
  /** Σ talonlarning to'langan qismi (talonPaidPart) shu oyda */
  talonPaid: number
  /** Σ to'lov yozuvlari shu oyda */
  paymentsSum: number
}

/** B2: (tashkilot, oy) bo'yicha Σ talon to'langan qismi > Σ to'lovlar. */
export function checkTalonPaidWithoutPayment(orgId: string, rows: TalonPaidRow[]): IntegrityFinding[] {
  const out: IntegrityFinding[] = []
  for (const r of rows) {
    if (!(r.talonPaid > r.paymentsSum)) continue
    out.push(make('talon_paid_without_payment', orgId, {
      entityId: r.entityId, month: r.month, expected: r.paymentsSum, actual: r.talonPaid,
      detail: `Talonlarda ${som(r.talonPaid)} to'langan deb turibdi, to'lov yozuvlari esa ${som(r.paymentsSum)}.`,
    }))
  }
  return out
}

// ───────────────────────────── C ─────────────────────────────

export interface ReceiptGroupRow {
  /** to'lov guruhi: payment.groupId, bo'lmasa to'lovning o'zi (eski yozuvlar) */
  groupId: string
  entityId: string
  /** guruhdagi turli tashkilotlar soni (normada 1) */
  entities: number
  payments: number
  /** guruhdagi to'lovlar yig'indisi */
  total: number
  /** BEKOR QILINMAGAN kvitansiyalar soni va yig'indisi */
  liveCount: number
  liveSum: number
  /** bekor qilinganlar — faqat ma'lumot uchun, hisobga olinmaydi */
  voidedCount: number
  /** bekor qilinmagan kvitansiya boshqa tashkilot yoki korxonaga bog'langan */
  wrongRef: number
  firstPaidAt: Date | null
  receiptRef: string | null
}

export interface OrphanReceiptRow {
  receiptId: string
  entityId: string
  receiptNumber: string
  amount: number
}

/**
 * C: har to'lov guruhi uchun (groupId; bo'lmasa to'lovning o'zi):
 *  - bekor qilinmagan kvitansiya soni 1 emas;
 *  - kvitansiya summasi guruh yig'indisiga teng emas;
 *  - kvitansiya boshqa tashkilotga/korxonaga bog'langan;
 *  + bekor qilinmagan, lekin to'lovga bog'lanmagan (paymentId = null) kvitansiyalar.
 *
 * Kvitansiya joriy etilishidan (korxonaning birinchi kvitansiyasi — `receiptsSince`) OLDINGI to'lovlarga
 * kvitansiya talab qilinmaydi: migratsiya eski to'lovlarga kvitansiya yaratmagan, aks holda har kecha minglab
 * "yolg'on" topilma chiqardi. `receiptsSince = null` — korxonada kvitansiya umuman yo'q.
 */
export function checkReceiptGroups(
  orgId: string,
  groups: ReceiptGroupRow[],
  orphans: OrphanReceiptRow[],
  receiptsSince: Date | null,
): IntegrityFinding[] {
  const out: IntegrityFinding[] = []

  for (const g of groups) {
    const reasons: string[] = []

    if (g.liveCount === 0) {
      const legacy = receiptsSince === null || (g.firstPaidAt !== null && g.firstPaidAt < receiptsSince)
      if (!legacy) reasons.push("Kvitansiya yo'q")
    } else if (g.liveCount > 1) {
      reasons.push(`Bir to'lov guruhiga ${g.liveCount} ta faol kvitansiya berilgan`)
    }
    if (g.liveCount >= 1 && g.liveSum !== g.total) {
      reasons.push(`Kvitansiya summasi (${som(g.liveSum)}) guruh yig'indisiga (${som(g.total)}) teng emas`)
    }
    if (g.wrongRef > 0) reasons.push("Kvitansiya boshqa tashkilot yoki korxonaga bog'langan")
    if (g.entities > 1) reasons.push("To'lov guruhi bir nechta tashkilotga tegishli")

    if (reasons.length === 0) continue
    out.push(make('receipt_group', orgId, {
      entityId: g.entityId, ref: g.receiptRef ?? g.groupId, expected: g.total, actual: g.liveSum,
      detail: `${reasons.join('; ')}.`,
    }))
  }

  for (const o of orphans) {
    out.push(make('receipt_group', orgId, {
      entityId: o.entityId, ref: o.receiptId, actual: o.amount,
      detail: `Kvitansiya ${o.receiptNumber} bekor qilinmagan, lekin hech qanday to'lovga bog'lanmagan.`,
    }))
  }
  return out
}

// ───────────────────────────── D ─────────────────────────────

export interface DebtPair {
  debt: number
  advance: number
}

export interface DebtTriangleRow {
  entityId: string
  billingMode: string
  /** queryEntityDebts (SQL, DR_CTE) */
  sql: DebtPair
  /** getEntityBalance (pure; DR_CTE qanday chaqirsa shunday) */
  pure: DebtPair
  /** buildReconciliation yakuniy saldosi (akt sverka) */
  akt: DebtPair
  /** Σ barcha to'lovlar */
  paymentsTotal: number
  /** Σ talonlarning to'langan qismi (talon rejimida) */
  talonPaidTotal: number
}

const samePair = (a: DebtPair, b: DebtPair) => a.debt === b.debt && a.advance === b.advance
const signed = (p: DebtPair) => p.debt - p.advance
const pairText = (p: DebtPair) => `qarz ${som(p.debt)}, avans ${som(p.advance)}`

/**
 * D: SQL qarzi, pure qarzi va akt sverka saldosi teng emas. Talon rejimida to'lovlar talonga tatbiq etilganidan
 * ko'p bo'lsa farq KUTILADI (ma'lum xato, 1A tuzatadi) — detailda `talon_advance?` belgisi.
 */
export function checkDebtTriangle(orgId: string, rows: DebtTriangleRow[]): IntegrityFinding[] {
  const out: IntegrityFinding[] = []
  for (const r of rows) {
    if (samePair(r.sql, r.pure) && samePair(r.sql, r.akt)) continue
    const talonAdvance = r.billingMode === 'talon' && r.paymentsTotal > r.talonPaidTotal
    out.push(make('debt_triangle', orgId, {
      entityId: r.entityId, expected: signed(r.akt), actual: signed(r.sql),
      detail: `SQL: ${pairText(r.sql)}; hisob-kitob: ${pairText(r.pure)}; akt sverka: ${pairText(r.akt)}. `
        + `Rejim: ${modeText(r.billingMode)}.`
        + (talonAdvance
          ? ` talon_advance? — to'lovlar (${som(r.paymentsTotal)}) talonlarga tatbiq etilgandan (${som(r.talonPaidTotal)}) ko'p; ma'lum xato, 1A tuzatadi.`
          : ''),
    }))
  }
  return out
}

/** D uchun tashkilotlarni deterministik tanlaydi: urug' (UZT sana) + id xeshi bo'yicha; kirish tartibiga bog'liq emas. */
export function pickSample(ids: string[], seed: string, limit = 200): string[] {
  const keyed = [...new Set(ids)].map(id => ({
    id,
    key: createHash('sha256').update(`${seed}:${id}`).digest('hex'),
  }))
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1))
  return keyed.slice(0, Math.max(0, limit)).map(k => k.id)
}

// ───────────────────────────── E ─────────────────────────────

/** 1..max oralig'ida yo'q raqamlar: ro'yxat ≤ limit, umumiy soni aniq. */
export function missingNumbers(
  present: number[],
  max: number,
  limit = 20,
): { missing: number[]; total: number } {
  const set = new Set<number>()
  for (const n of present) if (Number.isInteger(n) && n >= 1 && n <= max) set.add(n)
  const total = Math.max(0, max - set.size)
  const missing: number[] = []
  for (let n = 1; n <= max && missing.length < limit; n++) if (!set.has(n)) missing.push(n)
  return { missing, total }
}

export interface ReceiptNumbersInput {
  /** `EKO-YYYY-N` shakliga mos kelmaydigan raqamlar */
  unparsable: { receiptId: string; number: string }[]
  /** yil bo'yicha: noyob raqamlar soni, eng katta raqam; `present` — faqat teshik bo'lgan yillar uchun (aks holda null) */
  years: { year: number; count: number; max: number; present: number[] | null }[]
}

const GAP_LIST_LIMIT = 20

/** E: korxona + yil ichida raqam teshigi yoki o'qilmaydigan raqam. Teshik SABABI taxmin qilinmaydi. */
export function checkReceiptNumbers(orgId: string, input: ReceiptNumbersInput): IntegrityFinding[] {
  const out: IntegrityFinding[] = []

  for (const u of input.unparsable) {
    out.push(make('receipt_number_gap', orgId, {
      ref: u.receiptId,
      detail: `Kvitansiya raqami o'qilmaydi: ${u.number}.`,
    }))
  }

  for (const y of [...input.years].sort((a, b) => a.year - b.year)) {
    if (y.count >= y.max) continue
    const info = y.present ? missingNumbers(y.present, y.max, GAP_LIST_LIMIT) : null
    const total = info ? info.total : y.max - y.count
    const list = info && info.missing.length > 0
      ? ` (${info.missing.map(n => formatReceiptNumber(y.year, n)).join(', ')}${total > info.missing.length ? ', …' : ''})`
      : ''
    out.push(make('receipt_number_gap', orgId, {
      expected: y.max, actual: y.count,
      detail: `${y.year}-yil: ${total} ta raqam yo'q${list}. Jami ${total} ta.`,
    }))
  }
  return out
}

// ───────────────────────────── F ─────────────────────────────

export interface AbsurdInput {
  payments: { id: string; entityId: string; month: string; amount: number }[]
  charges: { id: string; entityId: string; month: string; expectedAmount: number }[]
  talons: { id: string; entityId: string; date: Date | string; amount: number }[]
}

/** F: to'lov summasi ≤ 0 yoki > maxPayment; hisob kutilgan summasi < 0; talon summasi < 0. */
export function checkAbsurdAmounts(orgId: string, input: AbsurdInput, maxPayment: number): IntegrityFinding[] {
  const out: IntegrityFinding[] = []

  for (const p of input.payments) {
    if (p.amount > 0 && p.amount <= maxPayment) continue
    out.push(make('absurd_amount', orgId, {
      entityId: p.entityId, month: p.month, ref: p.id, actual: p.amount,
      detail: p.amount > maxPayment
        ? `To'lov summasi ${som(p.amount)} — ruxsat etilgan chegaradan (${som(maxPayment)}) katta.`
        : `To'lov summasi ${som(p.amount)} — musbat emas.`,
    }))
  }
  for (const c of input.charges) {
    if (c.expectedAmount >= 0) continue
    out.push(make('absurd_amount', orgId, {
      entityId: c.entityId, month: c.month, ref: c.id, actual: c.expectedAmount,
      detail: `Oylik hisobning kutilgan summasi manfiy: ${som(c.expectedAmount)}.`,
    }))
  }
  for (const t of input.talons) {
    if (t.amount >= 0) continue
    out.push(make('absurd_amount', orgId, {
      entityId: t.entityId, month: talonMonth(t.date) || undefined, ref: t.id, actual: t.amount,
      detail: `Talon summasi manfiy: ${som(t.amount)}.`,
    }))
  }
  return out
}

// ───────────────────────────── Xulosa ─────────────────────────────

export type IntegrityRunStatus = 'ok' | 'findings' | 'error'

export interface IntegritySummary {
  /** barcha 9 tekshiruv (nol ham) */
  counts: Record<IntegrityCheck, number>
  /** birinchi `sampleLimit` ta topilma: pul tekshiruvlari oldin, tartib deterministik */
  sample: IntegrityFinding[]
  total: number
}

const CHECK_ORDER = new Map<IntegrityCheck, number>(ALL_CHECKS.map((c, i) => [c, i]))

function compareFindings(a: IntegrityFinding, b: IntegrityFinding): number {
  const byCheck = (CHECK_ORDER.get(a.check) ?? 0) - (CHECK_ORDER.get(b.check) ?? 0)
  if (byCheck !== 0) return byCheck
  const keys: Array<(f: IntegrityFinding) => string> = [
    f => f.entityId ?? '', f => f.month ?? '', f => f.ref ?? '', f => f.detail,
  ]
  for (const k of keys) {
    const x = k(a)
    const y = k(b)
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/**
 * Topilmalarni xulosalaydi. `totals` — SQL'dagi ANIQ jami (qatorlar soni cheklangan bo'lganda); u topilmalar
 * sonidan kichik bo'lsa e'tiborga olinmaydi.
 */
export function summarize(
  findings: IntegrityFinding[],
  totals: Partial<Record<IntegrityCheck, number>> = {},
  sampleLimit = 200,
): IntegritySummary {
  const counts = Object.fromEntries(ALL_CHECKS.map(c => [c, 0])) as Record<IntegrityCheck, number>
  for (const f of findings) counts[f.check] += 1
  for (const c of ALL_CHECKS) {
    const t = totals[c]
    if (typeof t === 'number' && t > counts[c]) counts[c] = t
  }
  const total = ALL_CHECKS.reduce((s, c) => s + counts[c], 0)
  const sample = [...findings].sort(compareFindings).slice(0, Math.max(0, sampleLimit))
  return { counts, sample, total }
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Egasiga (ops kanal) kechasi yuboriladigan BITTA xabar: korxonalar soni va farqlar soni turlar bo'yicha.
 * Ism, telefon, STIR YO'Q. Farq ham, xato ham bo'lmasa — `null` (xabar yuborilmaydi: "So what?" testi).
 */
export function buildIntegrityDigest(
  runs: { status: IntegrityRunStatus; counts: Partial<Record<IntegrityCheck, number>> }[],
): string | null {
  const withFindings = runs.filter(r => r.status === 'findings')
  const errored = runs.filter(r => r.status === 'error')
  if (withFindings.length === 0 && errored.length === 0) return null

  const totals = Object.fromEntries(ALL_CHECKS.map(c => [c, 0])) as Record<IntegrityCheck, number>
  for (const r of withFindings) for (const c of ALL_CHECKS) totals[c] += r.counts[c] ?? 0

  const lines = [
    '<b>EkoHisob: pul yaxlitligi tekshiruvi</b>',
    `Korxonalar: ${runs.length} ta · farq topilgan: ${withFindings.length} ta`
      + (errored.length > 0 ? ` · xato bilan tugagan: ${errored.length} ta` : ''),
  ]
  for (const c of ALL_CHECKS) {
    if (totals[c] > 0) lines.push(`• ${escHtml(CHECK_LABELS[c])}: ${totals[c]}`)
  }
  lines.push("Batafsil: EkoHisob → Sozlamalar → Tizim holati.")
  return lines.join('\n')
}
