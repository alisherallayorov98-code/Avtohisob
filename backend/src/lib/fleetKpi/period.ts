// KPI oy chegaralari — kun chegarasi UTC+5 (loyihaning yagona qoidasi).

export const UZT_OFFSET_MS = 5 * 3600 * 1000
const DAY_MS = 86400000

export function isValidMonth(m: unknown): m is string {
  if (typeof m !== 'string' || !/^\d{4}-\d{2}$/.test(m)) return false
  const mo = Number(m.slice(5, 7))
  return mo >= 1 && mo <= 12
}

/** "YYYY-MM" → [oy boshi, keyingi oy boshi) UZT bo'yicha (UTC Date). */
export function monthBounds(month: string): { start: Date; end: Date } {
  const [y, m] = month.split('-').map(Number)
  return {
    start: new Date(Date.UTC(y, m - 1, 1) - UZT_OFFSET_MS),
    end: new Date(Date.UTC(y, m, 1) - UZT_OFFSET_MS),
  }
}

/** UTC vaqt → UZT kuni "YYYY-MM-DD". */
export function dayKey(d: Date | string): string {
  const t = new Date(d).getTime()
  if (!Number.isFinite(t)) return ''
  return new Date(t + UZT_OFFSET_MS).toISOString().slice(0, 10)
}

/** Kalendar sana (@db.Date — UTC yarim tun) → "YYYY-MM-DD" (UZT siljishisiz). */
export function calendarKey(d: Date | string): string {
  const t = new Date(d).getTime()
  if (!Number.isFinite(t)) return ''
  return new Date(t).toISOString().slice(0, 10)
}

/** Ikki "YYYY-MM-DD" kun orasidagi farq (b − a), kunlarda. */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS)
}

export function addDaysKey(key: string, n: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

export function currentMonth(now: Date = new Date()): string {
  return dayKey(now).slice(0, 7)
}

/**
 * Hisob "qaysi holatga" qilinadi: o'tgan oy — oy oxiri, joriy oy — hozir.
 * Kelajak oy — oy boshi (hech narsa hisoblanmaydi).
 */
export function asOfFor(month: string, now: Date = new Date()): Date {
  const { start, end } = monthBounds(month)
  if (now.getTime() >= end.getTime()) return end
  if (now.getTime() < start.getTime()) return start
  return now
}

export type CloseDecision =
  | { ok: true }
  | { ok: false; status: 400 | 409; error: string }

/** Faqat O'TGAN oy yopiladi; yopilgani qayta yopilmaydi. */
export function decideClose(input: { month: string; currentMonth: string; alreadyClosed: boolean }): CloseDecision {
  if (!isValidMonth(input.month)) return { ok: false, status: 400, error: "Oy formati noto'g'ri" }
  if (input.month >= input.currentMonth) {
    return { ok: false, status: 400, error: "Faqat o'tgan oyni yopish mumkin (joriy oy hali tugamagan)" }
  }
  if (input.alreadyClosed) return { ok: false, status: 409, error: 'Bu oy allaqachon yopilgan' }
  return { ok: true }
}
