// Ish vaqti jadvali (UZT, UTC+5). Ish vaqtidan tashqari daqiqalar serverda ham QABUL QILINMAYDI —
// agent noto'g'ri sozlangan bo'lsa ham xodimning shaxsiy vaqti yozilmaydi.

export const UZT_OFFSET_MS = 5 * 3600 * 1000

export interface WorkSchedule {
  workStart: string     // "08:00"
  workEnd: string       // "18:00"
  lunchStart?: string | null
  lunchEnd?: string | null
  workDays: number[]    // 0=Yakshanba .. 6=Shanba
  idleSec: number
  trackTitles: boolean
  retentionDays: number
}

export const DEFAULT_SCHEDULE: WorkSchedule = {
  workStart: '08:00', workEnd: '18:00', lunchStart: '13:00', lunchEnd: '14:00',
  workDays: [1, 2, 3, 4, 5, 6], idleSec: 300, trackTitles: false, retentionDays: 90,
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

export function parseHHMM(s: string | null | undefined): number | null {
  if (!s) return null
  const m = HHMM.exec(s)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** UZT bo'yicha: hafta kuni va kun ichidagi daqiqa. */
export function uzLocal(d: Date): { day: number; minuteOfDay: number; dateKey: string } {
  const l = new Date(d.getTime() + UZT_OFFSET_MS)
  return {
    day: l.getUTCDay(),
    minuteOfDay: l.getUTCHours() * 60 + l.getUTCMinutes(),
    dateKey: l.toISOString().slice(0, 10),
  }
}

/** Shu vaqt ish vaqtimi (ish kuni, ish soatlari ichida, tushlikdan tashqari). */
export function isWorkTime(d: Date, s: WorkSchedule): boolean {
  const { day, minuteOfDay } = uzLocal(d)
  if (!s.workDays.includes(day)) return false
  const start = parseHHMM(s.workStart)
  const end = parseHHMM(s.workEnd)
  if (start === null || end === null || minuteOfDay < start || minuteOfDay >= end) return false
  const ls = parseHHMM(s.lunchStart)
  const le = parseHHMM(s.lunchEnd)
  if (ls !== null && le !== null && minuteOfDay >= ls && minuteOfDay < le) return false
  return true
}

/** Sozlamani tekshiradi; xato matni yoki null. */
export function validateSchedule(s: Partial<WorkSchedule>): string | null {
  const start = parseHHMM(s.workStart)
  const end = parseHHMM(s.workEnd)
  if (start === null || end === null) return "Ish vaqti HH:MM ko'rinishida bo'lishi kerak"
  if (start >= end) return "Ish tugashi boshlanishidan keyin bo'lishi kerak"
  const hasLunch = !!(s.lunchStart || s.lunchEnd)
  if (hasLunch) {
    const ls = parseHHMM(s.lunchStart)
    const le = parseHHMM(s.lunchEnd)
    if (ls === null || le === null || ls >= le) return "Tushlik vaqti noto'g'ri"
    if (ls < start || le > end) return "Tushlik ish vaqti ichida bo'lishi kerak"
  }
  if (!Array.isArray(s.workDays) || s.workDays.length === 0 || s.workDays.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
    return 'Kamida bitta ish kuni tanlang'
  }
  if (!Number.isInteger(s.idleSec) || (s.idleSec as number) < 60 || (s.idleSec as number) > 1800) {
    return "Bo'sh turish chegarasi 1–30 daqiqa bo'lishi kerak"
  }
  if (!Number.isInteger(s.retentionDays) || (s.retentionDays as number) < 7 || (s.retentionDays as number) > 365) {
    return "Saqlash muddati 7–365 kun bo'lishi kerak"
  }
  return null
}
