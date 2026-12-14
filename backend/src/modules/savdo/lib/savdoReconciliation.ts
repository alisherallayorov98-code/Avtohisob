// Savdo — mijoz bilan AKT-SVERKA (o'zaro hisob-kitobni solishtirish dalolatnomasi), pure.
// Debet — mijozga sotilgan (qarzi oshdi), kredit — mijoz to'lagan (qarzi kamaydi).
// Qoldiq musbat — mijoz qarzdor, manfiy — mijozning avansi (ortiqcha to'lovi).
// Bekor qilingan sotuv/to'lovlar kiritilmaydi (chaqiruvchi filtrlaydi).
// EkoHisob reconciliation.ts dan ATAYLAB alohida (modul izolatsiyasi).

export interface ReconEvent {
  at: Date
  kind: 'sale' | 'payment'
  doc: string
  note: string
  amount: number
}

export interface ReconRow extends ReconEvent {
  debit: number
  credit: number
  balance: number
}

export interface ReconResult {
  opening: number
  debit: number
  credit: number
  closing: number
  rows: ReconRow[]
}

const round2 = (n: number): number => Math.round(n * 100) / 100

export function buildReconciliation(events: ReconEvent[], from?: Date | null, to?: Date | null): ReconResult {
  // Bir vaqtdagi sotuv va to'lovda — avval sotuv (naqd sotuvning avto-to'lovi qoldiqni manfiyga tushirmasin)
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime() || (a.kind === b.kind ? 0 : a.kind === 'sale' ? -1 : 1))
  let balance = 0
  let opening = 0
  let debit = 0
  let credit = 0
  const rows: ReconRow[] = []
  for (const e of sorted) {
    if (to && e.at > to) break
    const d = e.kind === 'sale' ? round2(e.amount) : 0
    const c = e.kind === 'payment' ? round2(e.amount) : 0
    balance = round2(balance + d - c)
    if (from && e.at < from) { opening = balance; continue }
    debit = round2(debit + d)
    credit = round2(credit + c)
    rows.push({ ...e, debit: d, credit: c, balance })
  }
  return { opening, debit, credit, closing: round2(opening + debit - credit), rows }
}
