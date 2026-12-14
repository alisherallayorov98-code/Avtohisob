import {
  computeInstallmentTotals, validateTerms, addMonths, buildSchedule, applyPayments, uzDay, daysBetween,
} from './installmentMath'

describe('computeInstallmentTotals', () => {
  it('ustama faqat boshlang\'ich to\'lovdan keyingi qoldiqqa', () => {
    const t = computeInstallmentTotals(10_000_000, { months: 6, downPayment: 2_000_000, markupPct: 10 })
    expect(t).toEqual({ financed: 8_000_000, markup: 800_000, total: 10_800_000, toSchedule: 8_800_000 })
  })
  it('ustamasiz — jami o\'zgarmaydi', () => {
    const t = computeInstallmentTotals(3_000_000, { months: 3, downPayment: 0, markupPct: 0 })
    expect(t.total).toBe(3_000_000)
    expect(t.markup).toBe(0)
  })
  it('noto\'g\'ri shartlarni rad etadi', () => {
    expect(() => validateTerms(100, { months: 0, downPayment: 0, markupPct: 0 })).toThrow(/muddati/)
    expect(() => validateTerms(100, { months: 61, downPayment: 0, markupPct: 0 })).toThrow(/muddati/)
    expect(() => validateTerms(100, { months: 2.5, downPayment: 0, markupPct: 0 })).toThrow(/muddati/)
    expect(() => validateTerms(100, { months: 3, downPayment: -1, markupPct: 0 })).toThrow(/manfiy/)
    expect(() => validateTerms(100, { months: 3, downPayment: 100, markupPct: 0 })).toThrow(/kam bo'lishi/)
    expect(() => validateTerms(100, { months: 3, downPayment: 0, markupPct: 101 })).toThrow(/Ustama/)
  })
})

describe('addMonths', () => {
  it('oy oxirini qisqartiradi va langar kunni saqlaydi', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-01-31', 2, 31)).toBe('2026-03-31')
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15')
  })
})

describe('uzDay / daysBetween', () => {
  it('UTC 20:00 — O\'zbekistonda ertasi kun', () => {
    expect(uzDay(new Date('2026-12-14T20:00:00Z'))).toBe('2026-12-15')
    expect(uzDay(new Date('2026-12-14T18:59:00Z'))).toBe('2026-12-14')
  })
  it('kunlar farqi', () => expect(daysBetween('2026-12-01', '2026-12-14')).toBe(13))
})

describe('buildSchedule', () => {
  it('boshlang\'ich to\'lov + oylar, qoldiq oxirgi oyga', () => {
    const rows = buildSchedule({ saleDay: '2026-12-14', firstDue: '2027-01-14', total: 1_000_000, downPayment: 100_000, months: 7 })
    expect(rows[0]).toEqual({ no: 0, dueDate: '2026-12-14', amount: 100_000 })
    expect(rows).toHaveLength(8)
    expect(rows[1]).toEqual({ no: 1, dueDate: '2027-01-14', amount: 128_571 })
    expect(rows[7].dueDate).toBe('2027-07-14')
    expect(rows[7].amount).toBe(128_574)
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(1_000_000)
  })
  it('boshlang\'ich to\'lovsiz — 0-qator yo\'q; 31-sana fevralda qisqaradi, keyin qaytadi', () => {
    const rows = buildSchedule({ saleDay: '2026-12-31', firstDue: '2027-01-31', total: 300, downPayment: 0, months: 3 })
    expect(rows.map(r => r.dueDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31'])
    expect(rows.map(r => r.amount)).toEqual([100, 100, 100])
  })
})

describe('applyPayments', () => {
  const schedule = buildSchedule({ saleDay: '2026-10-01', firstDue: '2026-11-01', total: 400, downPayment: 100, months: 3 })
  it('eng eski oydan yopadi, kechikkan summa va kunlarni beradi', () => {
    const s = applyPayments(schedule, 150, '2026-12-14')
    expect(s.rows.map(r => r.status)).toEqual(['paid', 'overdue', 'overdue', 'upcoming'])
    expect(s.rows[1]).toMatchObject({ paid: 50, remaining: 50, daysLate: 43 })
    expect(s.overdueAmount).toBe(150)
    expect(s.overdueDays).toBe(43)
    expect(s.next).toEqual({ dueDate: '2026-11-01', amount: 50 })
    expect(s.remaining).toBe(250)
    expect(s.closed).toBe(false)
  })
  it('muddati kelmagan qisman to\'lov — partial', () => {
    const s = applyPayments(schedule, 150, '2026-10-15')
    expect(s.rows[1].status).toBe('partial')
    expect(s.overdueAmount).toBe(0)
  })
  it('to\'liq va ortiqcha to\'lov — yopilgan', () => {
    const s = applyPayments(schedule, 500, '2027-06-01')
    expect(s.closed).toBe(true)
    expect(s.remaining).toBe(0)
    expect(s.next).toBeNull()
  })
  it('to\'lov kuni o\'zi kechikish emas', () => {
    const s = applyPayments(schedule, 100, '2026-11-01')
    expect(s.rows[1].status).toBe('upcoming')
  })
})
