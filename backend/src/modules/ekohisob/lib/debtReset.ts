// "Qarzni noldan boshlash" rejasi (DB'siz, testlanadi).
//
// QOIDA: boshlanish oyidan OLDINGI oylarda, avans (FIFO) qoplaganidan KEYIN qolgan qarz qadar
// kutilgan summa kamaytiriladi. Hech narsa o'chirilmaydi, to'lovlarga tegilmaydi. Butun
// kutilgan summa emas, faqat QOLGAN QARZ kamaytiriladi — aks holda allaqachon qarzga o'tgan
// pul "avans" bo'lib qayta paydo bo'lardi.

import { getEntityBalance, chargeRowStatus, talonPaidPart, talonMonth } from './debtMath'

export interface ResetCharge { id: string; month: string; expectedAmount: number; paidAmount: number }
export interface ResetTalon { id: string; date: Date | string; amount: number; paid: boolean; paidAmount: number }

export interface ChargeChange {
  id: string
  before: { expectedAmount: number }
  after: { expectedAmount: number; status: 'open' | 'partial' | 'paid' }
}
export interface TalonChange {
  id: string
  before: { amount: number }
  after: { amount: number; paid: boolean; paidAmount: number }
}
export interface EntityReset {
  /** hisobdan chiqariladigan qarz (so'm) */
  amount: number
  charges: ChargeChange[]
  talons: TalonChange[]
}

export function planEntityReset(
  input: { billingMode: string; charges?: ResetCharge[]; talons?: ResetTalon[] },
  startMonth: string,
): EntityReset {
  const out: EntityReset = { amount: 0, charges: [], talons: [] }
  if (input.billingMode !== 'monthly_fixed' && input.billingMode !== 'talon') return out

  const balance = getEntityBalance({ billingMode: input.billingMode, charges: input.charges, talons: input.talons })
  for (const m of balance.months) {
    if (m.month >= startMonth || m.debt <= 0) continue
    let left = m.debt
    if (input.billingMode === 'monthly_fixed') {
      for (const c of (input.charges ?? []).filter(c => c.month === m.month)) {
        const take = Math.min(left, c.expectedAmount)
        if (take <= 0) continue
        left -= take
        const expectedAmount = c.expectedAmount - take
        out.charges.push({
          id: c.id,
          before: { expectedAmount: c.expectedAmount },
          after: { expectedAmount, status: chargeRowStatus(expectedAmount, c.paidAmount) },
        })
      }
    } else {
      for (const t of (input.talons ?? []).filter(t => talonMonth(t.date) === m.month)) {
        const paidPart = talonPaidPart(t)
        const take = Math.min(left, t.amount - paidPart)
        if (take <= 0) continue
        left -= take
        const amount = t.amount - take
        out.talons.push({ id: t.id, before: { amount: t.amount }, after: { amount, paid: paidPart >= amount, paidAmount: paidPart } })
      }
    }
    out.amount += m.debt - left
  }
  return out
}
