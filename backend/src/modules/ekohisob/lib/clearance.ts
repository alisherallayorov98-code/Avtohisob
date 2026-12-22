// "Qarzdorlik yo'q" ma'lumotnomasi qoidalari (sof).
//
// Ma'lumotnoma O'TGAN OY oxirigacha bo'lgan holatni tasdiqlaydi: joriy oy hali tugamagan.
// Qarz manbai — kanonik (avans eng eski qarzni qoplagandan keyingi) qarzdor oylar ro'yxati.

/** "2026-01" → "2025-12" */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** "2026-02" → "2026-02-28" */
export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

export type ClearanceVerdict =
  | { ok: true }
  | { ok: false; reason: 'debt'; amount: number; months: string[] }
  /** Qarzni avtomatik tasdiqlab bo'lmaydi — admin ongli ravishda tasdiqlashi kerak */
  | { ok: false; reason: 'needs_confirm'; why: 'variable' | 'no_documents' }

export function clearanceVerdict(input: {
  billingMode: string
  totalDebt: number
  unpaidMonths: string[]
  currentMonth: string
  /** tashkilotda hisob / talon / to'lovdan kamida bittasi bormi */
  hasDocuments: boolean
  confirmed?: boolean
}): ClearanceVerdict {
  const { billingMode, unpaidMonths, currentMonth, hasDocuments, confirmed } = input
  if (billingMode === 'variable') {
    return confirmed ? { ok: true } : { ok: false, reason: 'needs_confirm', why: 'variable' }
  }
  const overdue = unpaidMonths.filter(m => m < currentMonth)
  if (overdue.length) return { ok: false, reason: 'debt', amount: input.totalDebt, months: overdue }
  if (!hasDocuments && !confirmed) return { ok: false, reason: 'needs_confirm', why: 'no_documents' }
  return { ok: true }
}
