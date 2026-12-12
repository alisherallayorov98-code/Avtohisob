// AutoHisob KPI ball hisobi — pure (DB yo'q).
//
// EkoHisob kpiMath bilan bir xil qoidalar, lekin ATAYLAB alohida nusxa: modullar izolatsiyasi
// (EkoHisob o'zgarsa AutoHisob ballari o'zgarib ketmasin).
//  1. Har ko'rsatkich: bajarilish % = qiymat / maqsad ("kam — yaxshi" bo'lsa teskari), cap dan oshmaydi.
//  2. Umumiy ball = vaznli o'rtacha. Qiymati yo'q ko'rsatkich (ma'lumot yetarli emas) hisobdan
//     CHIQARILADI — xodim ma'lumot yo'qligi uchun jazolanmaydi — va "ma'lumot yo'q" deb belgilanadi.
//  3. 1-bosqichda bonus yo'q: faqat ball.

export type KpiDirection = 'higher' | 'lower'

export const DEFAULT_CAP_PERCENT = 120

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Bitta ko'rsatkichning bajarilish foizi (0..cap).
 *  - higher: qiymat/maqsad. Maqsad ≤ 0 bo'lsa: qiymat > 0 → 100, aks holda 0.
 *  - lower: qiymat ≤ maqsad → 100; undan oshgan sari kamayadi, maqsad×2 da 0 (maqsad 0 bo'lsa — 1 birlikda 0).
 */
export function achievementPercent(
  value: number, target: number, direction: KpiDirection, cap: number = DEFAULT_CAP_PERCENT,
): number {
  const v = Number.isFinite(value) ? Math.max(0, value) : 0
  const t = Number.isFinite(target) ? Math.max(0, target) : 0

  if (direction === 'lower') {
    if (v <= t) return 100
    const denom = Math.max(t, 1)
    return round1(Math.max(0, 100 - ((v - t) / denom) * 100))
  }

  if (t <= 0) return v > 0 ? 100 : 0
  return round1(Math.min(cap, (v / t) * 100))
}

export interface IndicatorInput {
  metric: string
  weight: number
  target: number
  direction: KpiDirection
  /** null — ma'lumot yetarli emas (hisobdan chiqadi) */
  value: number | null
}

export interface IndicatorScore extends IndicatorInput {
  achievement: number | null
  /** Umumiy ballga hissasi (ball punkti) */
  points: number | null
  excluded: boolean
}

export interface ScoreResult {
  /** 0..cap; hech bir ko'rsatkich hisoblanmasa null ("baholab bo'lmadi") */
  score: number | null
  items: IndicatorScore[]
  usedWeight: number
  /** Vazni bor, lekin ma'lumoti yo'q ko'rsatkichlar soni */
  missingCount: number
}

export function computeScore(indicators: IndicatorInput[], cap: number = DEFAULT_CAP_PERCENT): ScoreResult {
  const used = indicators.filter(i => i.weight > 0 && i.value !== null)
  const usedWeight = used.reduce((s, i) => s + i.weight, 0)

  let total = 0
  const items: IndicatorScore[] = indicators.map(i => {
    const achievement = i.value === null ? null : achievementPercent(i.value, i.target, i.direction, cap)
    const excluded = i.weight <= 0 || achievement === null
    if (excluded || usedWeight <= 0) return { ...i, achievement, points: null, excluded: true }
    const exact = (achievement * i.weight) / usedWeight
    total += exact
    return { ...i, achievement, points: round1(exact), excluded: false }
  })

  return {
    score: usedWeight > 0 ? round1(Math.min(cap, total)) : null,
    items,
    usedWeight,
    missingCount: indicators.filter(i => i.weight > 0 && i.value === null).length,
  }
}

/** Ko'rsatkich sozlamasini tekshiradi; xato matni yoki null. */
export function validateIndicatorSettings(i: { weight?: unknown; target?: unknown }, direction: KpiDirection): string | null {
  const weight = Number(i.weight)
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) return "Vazn 0 dan 100 gacha bo'lishi kerak"
  const target = Number(i.target)
  if (!Number.isFinite(target) || target < 0) return "Maqsad manfiy bo'lmasligi kerak"
  if (direction === 'higher' && target <= 0) return "«Ko'p — yaxshi» ko'rsatkichda maqsad 0 dan katta bo'lishi kerak"
  return null
}
