// AutoHisob KPI ko'rsatkichlari — katalog va pure hisoblagichlar (DB yo'q).
//
// Tamoyil: ko'rsatkich xodim NAZORAT QILA OLADIGAN narsani o'lchaydi va soxta yozuv bilan
// oshirib bo'lmaydigan bo'lishi kerak. Shuning uchun "soni" ning vazni kichik, asosiy
// ko'rsatkichlar — ulush (o'z vaqtida, dalil bilan, rad etilmagan).
// Ma'lumot yetarli bo'lmasa qiymat null — ko'rsatkich hisobdan chiqadi (jazo emas).

import { KpiDirection } from './score'
import { dayKey, calendarKey, dayDiff, addDaysKey } from './period'

export type KpiRole = 'mechanic' | 'driver'

export interface MetricDef {
  key: string
  role: KpiRole
  label: string
  unit: string
  direction: KpiDirection
  hint: string
  defaultTarget: number
  defaultWeight: number
}

/** Ta'mir sanasidan keyin necha kun ichida kiritilsa — "o'z vaqtida". */
export const ON_TIME_DAYS = 2
/** Eski qism ta'mir tasdiqlangandan keyin necha kun ichida topshirilishi kerak. */
export const OLD_PART_GRACE_DAYS = 7
/** Parvarish topshirig'i belgilangan kundan keyin necha kun ichida bajarilsa — "o'z vaqtida". */
export const CARE_GRACE_DAYS = 1

export const METRICS: MetricDef[] = [
  // ── Mexanik (ta'mirni kiritgan xodim) ──
  {
    key: 'on_time_rate', role: 'mechanic', label: "O'z vaqtida kiritilgan ta'mirlar", unit: '%', direction: 'higher',
    hint: `Ta'mir sanasidan ${ON_TIME_DAYS} kun ichida tizimga kiritilganlar ulushi`,
    defaultTarget: 90, defaultWeight: 35,
  },
  {
    key: 'evidence_rate', role: 'mechanic', label: 'Rasm (dalil) biriktirilgan', unit: '%', direction: 'higher',
    hint: "Rasm/dalil biriktirilgan ta'mirlar ulushi",
    defaultTarget: 80, defaultWeight: 20,
  },
  {
    key: 'old_parts_overdue', role: 'mechanic', label: 'Topshirilmagan eski qismlar', unit: 'ta', direction: 'lower',
    hint: `Ta'mirdan ${OLD_PART_GRACE_DAYS} kundan ko'p o'tib ham topshirilmagan eski ehtiyot qismlar. Maqsad — ruxsat etilgan eng ko'p son`,
    defaultTarget: 2, defaultWeight: 20,
  },
  {
    key: 'rejected_rate', role: 'mechanic', label: "Rad etilgan ta'mirlar", unit: '%', direction: 'lower',
    hint: "Admin rad etgan ta'mirlar ulushi. Maqsad — ruxsat etilgan eng ko'p foiz",
    defaultTarget: 10, defaultWeight: 15,
  },
  {
    key: 'records_count', role: 'mechanic', label: "Kiritilgan ta'mirlar soni", unit: 'ta', direction: 'higher',
    hint: "Oy ichida kiritilgan (rad etilmagan) ta'mirlar. Vazni ataylab kichik — sonni soxta yozuv bilan oshirmaslik uchun",
    defaultTarget: 15, defaultWeight: 10,
  },
  // ── Haydovchi (Telegram parvarish botiga ulangan) ──
  {
    key: 'care_on_time_rate', role: 'driver', label: "O'z vaqtida bajarilgan parvarish", unit: '%', direction: 'higher',
    hint: `Parvarish topshiriqlari belgilangan kundan ${CARE_GRACE_DAYS} kun ichida bajarilgan ulushi`,
    defaultTarget: 90, defaultWeight: 40,
  },
  {
    key: 'care_done_rate', role: 'driver', label: 'Bajarilgan parvarish', unit: '%', direction: 'higher',
    hint: "Oy ichidagi parvarish topshiriqlaridan bajarilgani (kechikkan bo'lsa ham)",
    defaultTarget: 100, defaultWeight: 30,
  },
  {
    key: 'fuel_over_pct', role: 'driver', label: "Yoqilg'i me'yordan ortiqcha", unit: '%', direction: 'lower',
    hint: "Mashina sarfi (to'ldirishdan to'ldirishgacha) me'yordan necha foiz ortiq. Me'yor yoki ma'lumot yetarli bo'lmasa hisobga olinmaydi",
    defaultTarget: 8, defaultWeight: 30,
  },
]

export function getMetric(role: string, key: string): MetricDef | undefined {
  return METRICS.find(m => m.role === role && m.key === key)
}

export function metricsOf(role: KpiRole): MetricDef[] {
  return METRICS.filter(m => m.role === role)
}

const pct = (num: number, den: number): number | null =>
  den > 0 ? Math.round((num / den) * 1000) / 10 : null

// ─── Mexanik ─────────────────────────────────────────────────────────────────

export interface MaintenanceInput {
  installationDate: Date | string
  createdAt: Date | string
  /** approved | pending_approval | rejected | withdrawn */
  status: string
  evidenceCount: number
}

export interface OldPartInput {
  createdAt: Date | string
  /** open | submitted | cleared | rejected */
  status: string
  submittedAt?: Date | string | null
  approvedAt?: Date | string | null
}

/**
 * Eski qism `asOf` holatida muddati o'tib topshirilmaganmi.
 * Xodim topshirgan (submitted) bo'lsa — uning tomonidan bajarilgan; rad etilsa qayta ochiq.
 */
export function isOldPartOverdue(d: OldPartInput, asOf: Date): boolean {
  const created = new Date(d.createdAt).getTime()
  if (!Number.isFinite(created)) return false
  if (created > asOf.getTime() - OLD_PART_GRACE_DAYS * 86400000) return false
  let resolvedAt: number | null = null
  // Xodim topshirgan payt hisoblanadi (admin kech tasdiqlasa xodim aybdor emas)
  if (d.status === 'cleared') resolvedAt = new Date(d.submittedAt ?? d.approvedAt ?? 0).getTime()
  else if (d.status === 'submitted') resolvedAt = new Date(d.submittedAt ?? 0).getTime()
  if (resolvedAt === null || !Number.isFinite(resolvedAt) || resolvedAt === 0) return true
  return resolvedAt > asOf.getTime()
}

/**
 * Mexanik ko'rsatkichlari. `records` — shu xodim SHU OYDA kiritgan ta'mirlar (createdAt bo'yicha);
 * `oldParts` — shu xodimning eski qism qarzlari (hammasi; muddat `asOf` ga nisbatan).
 */
export function mechanicMetrics(
  records: MaintenanceInput[], oldParts: OldPartInput[], asOf: Date,
): Record<string, number | null> {
  const all = records.filter(r => r.status !== 'withdrawn')
  const rejected = all.filter(r => r.status === 'rejected').length
  const counted = all.filter(r => r.status !== 'rejected')

  const onTime = counted.filter(r => {
    const inst = dayKey(r.installationDate)
    const made = dayKey(r.createdAt)
    if (!inst || !made) return false
    return dayDiff(inst, made) <= ON_TIME_DAYS
  }).length

  return {
    records_count: counted.length,
    on_time_rate: pct(onTime, counted.length),
    evidence_rate: pct(counted.filter(r => r.evidenceCount > 0).length, counted.length),
    rejected_rate: pct(rejected, all.length),
    old_parts_overdue: oldParts.filter(d => isOldPartOverdue(d, asOf)).length,
  }
}

// ─── Haydovchi ───────────────────────────────────────────────────────────────

export interface CareInput {
  /** Belgilangan kun (@db.Date) */
  dueDate: Date | string
  /** pending | done | skipped */
  status: string
  submittedAt?: Date | string | null
}

export interface FuelInput {
  /** Me'yordan ortiqcha foiz (manfiy — tejamkor); null — hisoblab bo'lmadi */
  overPct: number | null
  liters: number
}

/**
 * Haydovchi ko'rsatkichlari.
 * `care` — shu oyda belgilangan topshiriqlar; `asOf` kunidan OLDINGI kunlar hisobga olinadi
 * (bugungi topshiriqni bajarishga hali vaqt bor). Kechirilgan (skipped) — hisobdan chiqadi.
 */
export function driverMetrics(care: CareInput[], fuel: FuelInput[], asOf: Date): Record<string, number | null> {
  const today = dayKey(asOf)
  const due = care.filter(c => c.status !== 'skipped' && calendarKey(c.dueDate) < today)
  const done = due.filter(c => c.status === 'done')
  const onTime = done.filter(c => {
    if (!c.submittedAt) return false
    const sub = dayKey(c.submittedAt)
    return !!sub && sub <= addDaysKey(calendarKey(c.dueDate), CARE_GRACE_DAYS)
  })

  // Yoqilg'i: litr bo'yicha vaznli o'rtacha ortiqcha foiz (tejamkorlik 0 deb olinadi — boshqa
  // mashinadagi ortiqchani "yopmasin")
  const known = fuel.filter(f => f.overPct !== null && Number.isFinite(f.overPct) && f.liters > 0)
  const litersSum = known.reduce((s, f) => s + f.liters, 0)
  const fuelOver = litersSum > 0
    ? Math.round((known.reduce((s, f) => s + Math.max(0, f.overPct as number) * f.liters, 0) / litersSum) * 10) / 10
    : null

  return {
    care_done_rate: pct(done.length, due.length),
    care_on_time_rate: pct(onTime.length, due.length),
    fuel_over_pct: fuelOver,
  }
}
