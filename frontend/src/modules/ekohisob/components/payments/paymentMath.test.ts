// Frontend ↔ backend kelishuvi: to'lovni taqsimlash ko'rsatmasi (previewAllocation) backend'dagi haqiqiy
// taqsimot (allocatePayment) bilan BIR XIL bo'lishi shart. Umumiy fixture:
//   backend/src/modules/ekohisob/lib/__fixtures__/allocation-cases.json
// (backend tomoni: lib/paymentAllocation.fixture.test.ts). Kutilgan natijalar qo'lda hisoblangan.

import { describe, it, expect } from 'vitest'
import fixture from '../../../../../../backend/src/modules/ekohisob/lib/__fixtures__/allocation-cases.json'
import { previewAllocation, advanceOf, totalDebt, parseAmount } from './paymentMath'

interface Case {
  name: string
  amount: number
  selectedMonth: string
  debts: Array<{ month: string; debt: number }>
  frontendSkip?: string
  knownFrontendDivergence?: string
  expected: {
    allocations: Array<{ month: string; amount: number }>
    advance: number
    appliedToOlder: number
    totalDebt: number
  }
}

const cases = (fixture as unknown as { cases: Case[] }).cases

/**
 * Backend butun qarz ro'yxatini (tanlangan oy ham ichida) oladi. UI esa serverdan ikkita narsa oladi:
 * tanlangan oyning qoldig'i (`remaining`) va BOSHQA ochiq oylar (`openDebts`, faqat musbat qarz).
 */
function toUi(c: Case) {
  const selectedRemaining = c.debts
    .filter(d => d.month === c.selectedMonth && d.debt > 0)
    .reduce((s, d) => s + d.debt, 0)
  const openDebts = c.debts.filter(d => d.month !== c.selectedMonth && d.debt > 0)
  return { selectedRemaining, openDebts }
}

describe('paymentMath ↔ allocation-cases.json', () => {
  it('fixture o\'qildi', () => {
    expect(cases.length).toBeGreaterThanOrEqual(25)
  })

  for (const c of cases) {
    const run = () => {
      const { selectedRemaining, openDebts } = toUi(c)
      // UI summani shu yo'l bilan oladi: parseAmount (butun, manfiy emas)
      const amount = parseAmount(c.amount)
      const plan = previewAllocation(amount, c.selectedMonth, selectedRemaining, openDebts)
      expect(plan).toEqual(c.expected.allocations)
      expect(advanceOf(amount, selectedRemaining, openDebts)).toBe(c.expected.advance)
      expect(totalDebt(selectedRemaining, openDebts)).toBe(c.expected.totalDebt)
    }

    if (c.frontendSkip) {
      it.skip(`${c.name} — o'tkazildi: ${c.frontendSkip}`, run)
    } else if (c.knownFrontendDivergence) {
      // Bilingan farq: test KUTILGAN (to'g'ri) natijani talab qiladi va hozir yiqiladi. Farq tuzatilganda
      // `it.fails` qizil bo'ladi — shunda fixture'dan knownFrontendDivergence bayrog'ini olib tashlang.
      it.fails(`${c.name} — BILINGAN FARQ: ${c.knownFrontendDivergence}`, run)
    } else {
      it(c.name, run)
    }
  }

  it('hech bir holatda ko\'rsatma summadan ko\'p taqsimlamaydi (Σ = summa)', () => {
    for (const c of cases) {
      if (c.frontendSkip) continue
      const { selectedRemaining, openDebts } = toUi(c)
      const amount = parseAmount(c.amount)
      const sum = previewAllocation(amount, c.selectedMonth, selectedRemaining, openDebts).reduce((s, a) => s + a.amount, 0)
      expect({ name: c.name, sum }).toEqual({ name: c.name, sum: amount })
    }
  })
})
