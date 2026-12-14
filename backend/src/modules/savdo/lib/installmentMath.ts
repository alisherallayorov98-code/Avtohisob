// Savdo — RASSROCHKA (bo'lib to'lash) hisobining YAGONA yadrosi (pure).
// Grafik saqlanmaydi: sotuv maydonlaridan (jami, boshlang'ich to'lov, oylar, birinchi sana)
// har safar qayta quriladi, to'lovlar esa sotuvga to'langan JAMI summadan eng eski oydan
// boshlab yopiladi (qarz yadrosi savdoDebtMath bilan bir xil yondashuv: saqlanmaydi, hisoblanadi).
// Penya YO'Q (ataylab) — faqat kechikkan summa va kunlar ko'rsatiladi.
// Sanalar 'YYYY-MM-DD' (O'zbekiston kuni, UTC+5) satri sifatida.

export const MAX_INSTALLMENT_MONTHS = 60
export const MAX_MARKUP_PCT = 100

const round2 = (n: number): number => Math.round(n * 100) / 100

export interface InstallmentTerms {
  months: number
  downPayment: number
  markupPct: number
}

export interface InstallmentTotals {
  /** Bo'lib to'lanadigan asosiy summa (tovar jami − boshlang'ich to'lov) */
  financed: number
  /** Ustama summasi (financed × foiz) */
  markup: number
  /** Sotuvning yakuniy jami summasi: tovar jami + ustama */
  total: number
  /** Oylarga bo'linadigan qism: total − boshlang'ich to'lov */
  toSchedule: number
}

/** Shartlarni tekshiradi; xato bo'lsa o'zbekcha matnli Error tashlaydi. */
export function validateTerms(goodsTotal: number, t: InstallmentTerms): void {
  if (!Number.isInteger(t.months) || t.months < 1 || t.months > MAX_INSTALLMENT_MONTHS) {
    throw new Error(`Rassrochka muddati 1–${MAX_INSTALLMENT_MONTHS} oy bo'lishi kerak`)
  }
  if (!Number.isFinite(t.downPayment) || t.downPayment < 0) throw new Error("Boshlang'ich to'lov manfiy bo'lishi mumkin emas")
  if (!Number.isFinite(t.markupPct) || t.markupPct < 0 || t.markupPct > MAX_MARKUP_PCT) {
    throw new Error(`Ustama 0–${MAX_MARKUP_PCT}% oralig'ida bo'lishi kerak`)
  }
  if (t.downPayment >= goodsTotal) throw new Error("Boshlang'ich to'lov sotuv summasidan kam bo'lishi kerak (aks holda bu naqd sotuv)")
}

/** Ustama faqat bo'lib to'lanadigan qismga (boshlang'ich to'lovdan keyingi qoldiqqa) qo'shiladi. */
export function computeInstallmentTotals(goodsTotal: number, t: InstallmentTerms): InstallmentTotals {
  validateTerms(goodsTotal, t)
  const financed = round2(goodsTotal - t.downPayment)
  const markup = round2(financed * t.markupPct / 100)
  const total = round2(goodsTotal + markup)
  return { financed, markup, total, toSchedule: round2(total - t.downPayment) }
}

/** 'YYYY-MM-DD' + n oy; kun oy uzunligiga qisqartiriladi (31-yanvar + 1 oy = 28/29-fevral). */
export function addMonths(day: string, n: number, anchorDay?: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const want = anchorDay ?? d
  const idx = (m - 1) + n
  const ty = y + Math.floor(idx / 12)
  const tm = ((idx % 12) + 12) % 12
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate()
  const td = Math.min(want, last)
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(td).padStart(2, '0')}`
}

/** Date → O'zbekiston kuni 'YYYY-MM-DD' (UTC+5). */
export function uzDay(d: Date): string {
  return new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10)
}

export interface ScheduleRow {
  /** 0 — boshlang'ich to'lov, 1..N — oylik to'lovlar */
  no: number
  dueDate: string
  amount: number
}

/**
 * To'lov grafigi. Oylik summa butun so'mga yaxlitlanadi, qoldiq (tiyin va bo'linmagan qism)
 * OXIRGI oyga qo'shiladi — grafik yig'indisi doim total'ga teng.
 */
export function buildSchedule(p: { saleDay: string; firstDue: string; total: number; downPayment: number; months: number }): ScheduleRow[] {
  const rows: ScheduleRow[] = []
  if (p.downPayment > 0) rows.push({ no: 0, dueDate: p.saleDay, amount: round2(p.downPayment) })
  const rest = round2(p.total - p.downPayment)
  const base = Math.floor(rest / p.months)
  const anchor = Number(p.firstDue.slice(8, 10))
  for (let i = 1; i <= p.months; i++) {
    const amount = i === p.months ? round2(rest - base * (p.months - 1)) : base
    rows.push({ no: i, dueDate: addMonths(p.firstDue, i - 1, anchor), amount })
  }
  return rows
}

export type RowStatus = 'paid' | 'partial' | 'overdue' | 'upcoming'

export interface ScheduleRowState extends ScheduleRow {
  paid: number
  remaining: number
  status: RowStatus
  /** Muddati o'tgan bo'lsa — necha kun */
  daysLate: number
}

export interface InstallmentState {
  rows: ScheduleRowState[]
  total: number
  paid: number
  remaining: number
  /** Muddati o'tgan, to'lanmagan summa */
  overdueAmount: number
  /** Eng eski kechikkan oydan beri kunlar (0 — kechikish yo'q) */
  overdueDays: number
  /** Keyingi to'lanmagan oy (kechikkan bo'lsa ham) */
  next: { dueDate: string; amount: number } | null
  closed: boolean
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000)
}

/** Sotuvga to'langan JAMI summani grafik oylariga eng eskisidan boshlab taqsimlaydi. */
export function applyPayments(schedule: ScheduleRow[], paidTotal: number, today: string): InstallmentState {
  let left = round2(Math.max(0, paidTotal))
  const rows: ScheduleRowState[] = schedule.map(r => {
    const paid = round2(Math.min(left, r.amount))
    left = round2(left - paid)
    const remaining = round2(r.amount - paid)
    const late = remaining > 0 && r.dueDate < today
    const status: RowStatus = remaining <= 0 ? 'paid' : late ? 'overdue' : paid > 0 ? 'partial' : 'upcoming'
    return { ...r, paid, remaining: Math.max(0, remaining), status, daysLate: late ? daysBetween(r.dueDate, today) : 0 }
  })
  const total = round2(schedule.reduce((s, r) => s + r.amount, 0))
  const paid = round2(rows.reduce((s, r) => s + r.paid, 0))
  const overdueRows = rows.filter(r => r.status === 'overdue')
  const nextRow = rows.find(r => r.remaining > 0)
  return {
    rows,
    total,
    paid,
    remaining: round2(total - paid),
    overdueAmount: round2(overdueRows.reduce((s, r) => s + r.remaining, 0)),
    overdueDays: overdueRows.length ? overdueRows[0].daysLate : 0,
    next: nextRow ? { dueDate: nextRow.dueDate, amount: nextRow.remaining } : null,
    closed: !nextRow,
  }
}
