// Buxgalteriya / ETTN — TTY (yuk xati) sanasi qoidasi (pure).
// Qonun: TTY bugundan ko'pi bilan N kalendar kun ortga yozilishi mumkin (odatda 5; dam olish kunlari
// alohida hisoblanmaydi). Bugun 15.12 bo'lsa — eng orqa sana 10.12.
//  - faktura sanasi [bugun−N, bugun] ichida → TTY = faktura sanasi
//  - faktura eskiroq → TTY = bugun, "kechikkan" belgisi bilan (mijoz rozi bo'lsa qo'lda o'z sanasiga
//    qaytarish mumkin — u holda "N kundan orqa" tasdig'i so'raladi)
//  - TTY fakturadan oldin ham, kelajakda ham bo'lmaydi.

export const DEFAULT_BACKDATE_DAYS = 5

const DAY = 86400_000
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** 'YYYY-MM-DD' + n kun */
export function addDays(day: string, n: number): string {
  return new Date(toMs(day) + n * DAY).toISOString().slice(0, 10)
}

/** b − a, kunlarda */
export function daysBetween(a: string, b: string): number {
  return Math.round((toMs(b) - toMs(a)) / DAY)
}

export function backdateLimit(today: string, backdateDays: number): string {
  return addDays(today, -Math.max(0, Math.floor(backdateDays)))
}

/** Faktura qancha kech TTY'ga tushdi (chegaradan oshgan bo'lsa), aks holda 0 */
export function lateDaysOf(invoiceDate: string, today: string, backdateDays: number): number {
  const gap = daysBetween(invoiceDate, today)
  return gap > backdateDays ? gap : 0
}

export interface TtnDatePlan { date: string; late: boolean; lateDays: number; future: boolean }

/** Avtomatik TTY sanasi */
export function planTtnDate(invoiceDate: string, today: string, backdateDays = DEFAULT_BACKDATE_DAYS): TtnDatePlan {
  if (invoiceDate > today) return { date: invoiceDate, late: false, lateDays: 0, future: true }
  if (invoiceDate >= backdateLimit(today, backdateDays)) return { date: invoiceDate, late: false, lateDays: 0, future: false }
  return { date: today, late: true, lateDays: lateDaysOf(invoiceDate, today, backdateDays), future: false }
}

export interface TtnDateCheck { error: string | null; backdated: boolean; lateDays: number }

/** Tanlangan (yoki qo'lda o'zgartirilgan) TTY sanasini tekshirish */
export function checkTtnDate(invoiceDate: string, ttnDate: string, today: string, backdateDays = DEFAULT_BACKDATE_DAYS): TtnDateCheck {
  const lateDays = lateDaysOf(invoiceDate, today, backdateDays)
  if (invoiceDate > today) return { error: 'faktura sanasi kelajakda — TTY faktura kunidan oldin yozilmaydi', backdated: false, lateDays: 0 }
  if (ttnDate < invoiceDate) return { error: "TTY sanasi faktura sanasidan oldin bo'lishi mumkin emas", backdated: false, lateDays }
  if (ttnDate > today) return { error: "TTY sanasi kelajakda bo'lishi mumkin emas", backdated: false, lateDays }
  return { error: null, backdated: ttnDate < backdateLimit(today, backdateDays), lateDays }
}
