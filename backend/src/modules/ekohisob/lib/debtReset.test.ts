import { planEntityReset } from './debtReset'
import { getEntityBalance } from './debtMath'
import { computeOpenDebts } from './paymentPlan'

const charge = (month: string, expectedAmount: number, paidAmount = 0) => ({ id: month, month, expectedAmount, paidAmount })

function apply(charges: ReturnType<typeof charge>[], start: string) {
  const plan = planEntityReset({ billingMode: 'monthly_fixed', charges }, start)
  const next = charges.map(c => {
    const ch = plan.charges.find(x => x.id === c.id)
    return ch ? { ...c, expectedAmount: ch.after.expectedAmount } : c
  })
  return { plan, balance: getEntityBalance({ billingMode: 'monthly_fixed', charges: next }) }
}

describe('planEntityReset — oylik', () => {
  it('eski qarz nolga tushadi, yangi oy qarzi qoladi', () => {
    const { plan, balance } = apply([charge('2026-11', 100), charge('2026-12', 100, 40), charge('2027-01', 100)], '2027-01')
    expect(plan.amount).toBe(160)
    expect(balance.totalDebt).toBe(100)
    expect(balance.unpaidMonths).toEqual(['2027-01'])
    expect(balance.advance).toBe(0)
  })
  it('keyingi oydagi ortiqcha to\'lov bilan yopilgan qarz avansga aylanib qaytmaydi', () => {
    const { plan, balance } = apply([charge('2026-10', 100), charge('2026-11', 100), charge('2026-12', 100, 200)], '2027-01')
    expect(plan.amount).toBe(100)
    expect(balance.totalDebt).toBe(0)
    expect(balance.advance).toBe(0)
  })
  it('haqiqiy avans saqlanadi', () => {
    const { plan, balance } = apply([charge('2026-11', 100), charge('2026-12', 100, 350)], '2027-01')
    expect(plan.amount).toBe(0)
    expect(balance.advance).toBe(150)
  })
  it('variable rejimida hech narsa o\'zgarmaydi', () => {
    expect(planEntityReset({ billingMode: 'variable', charges: [charge('2026-11', 100)] }, '2027-01').amount).toBe(0)
  })
})

describe('planEntityReset — talon', () => {
  it('to\'lanmagan qoldiq kamayadi, to\'langan qism saqlanadi', () => {
    const talons = [
      { id: 'a', date: '2026-11-05', amount: 100, paid: false, paidAmount: 30 },
      { id: 'b', date: '2027-01-05', amount: 100, paid: false, paidAmount: 0 },
    ]
    const plan = planEntityReset({ billingMode: 'talon', talons }, '2027-01')
    expect(plan.amount).toBe(70)
    expect(plan.talons).toEqual([{ id: 'a', before: { amount: 100 }, after: { amount: 30, paid: true, paidAmount: 30 } }])
  })
})

describe('noldan boshlangandan keyingi to\'lov', () => {
  const base = { billingMode: 'monthly_fixed', monthlyFee: 100, selectedMonth: '2026-12', charges: [] }
  it('boshlanish oyidan oldingi oyga oylik qarz qo\'shilmaydi', () => {
    expect(computeOpenDebts({ ...base, noDebtBefore: '2027-01' })).toEqual([])
    expect(computeOpenDebts(base)).toEqual([{ month: '2026-12', debt: 100 }])
  })
})
