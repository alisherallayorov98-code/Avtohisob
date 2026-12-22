// Backend ↔ frontend kelishuvi: to'lovni taqsimlashning BITTA umumiy fixture'i.
// Frontend tomoni: frontend/src/modules/ekohisob/components/payments/paymentMath.test.ts (shu faylni o'qiydi).
// Kutilgan natijalar QO'LDA hisoblangan — kod natijasidan ko'chirilmagan, shuning uchun bu mustaqil tekshiruv.

import * as fs from 'fs'
import * as path from 'path'
import { allocatePayment } from './paymentAllocation'

interface Case {
  name: string
  amount: number
  selectedMonth: string
  debts: Array<{ month: string; debt: number }>
  expected: {
    allocations: Array<{ month: string; amount: number }>
    advance: number
    appliedToOlder: number
    totalDebt: number
  }
}

const cases: Case[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, '__fixtures__', 'allocation-cases.json'), 'utf8'),
).cases

describe('allocation-cases.json (backend)', () => {
  it('fixture yetarli katta va nomlari takrorlanmaydi', () => {
    expect(cases.length).toBeGreaterThanOrEqual(25)
    expect(new Set(cases.map(c => c.name)).size).toBe(cases.length)
  })

  it.each(cases.map(c => [c.name, c] as const))('%s', (_name, c) => {
    const r = allocatePayment(c.amount, c.selectedMonth, c.debts)
    expect(r.allocations).toEqual(c.expected.allocations)
    expect(r.advance).toBe(c.expected.advance)
    expect(r.appliedToOlder).toBe(c.expected.appliedToOlder)
  })

  it('fixture o\'zi ichki izchil: yig\'indi = summa (butun qismi), totalDebt = musbat qarzlar yig\'indisi', () => {
    for (const c of cases) {
      const paid = Math.max(0, Math.trunc(c.amount))
      const sum = c.expected.allocations.reduce((s, a) => s + a.amount, 0)
      expect({ name: c.name, sum }).toEqual({ name: c.name, sum: paid })
      const positive = c.debts.reduce((s, d) => s + Math.max(0, d.debt), 0)
      expect({ name: c.name, total: c.expected.totalDebt }).toEqual({ name: c.name, total: positive })
      // avans = summa − jami qarz (kamida 0)
      expect({ name: c.name, adv: c.expected.advance }).toEqual({ name: c.name, adv: Math.max(0, paid - positive) })
    }
  })
})
