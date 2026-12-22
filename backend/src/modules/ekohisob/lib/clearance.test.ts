import { clearanceVerdict, lastDayOfMonth, previousMonth } from './clearance'

const base = { billingMode: 'monthly_fixed', totalDebt: 0, unpaidMonths: [] as string[], currentMonth: '2026-12', hasDocuments: true }

describe('clearance', () => {
  it('oy arifmetikasi', () => {
    expect(previousMonth('2026-01')).toBe('2025-12')
    expect(previousMonth('2026-12')).toBe('2026-11')
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29')
    expect(lastDayOfMonth('2026-11')).toBe('2026-11-30')
  })
  it('faqat joriy oy ochiq — beriladi', () => {
    expect(clearanceVerdict({ ...base, totalDebt: 100, unpaidMonths: ['2026-12'] })).toEqual({ ok: true })
  })
  it('o\'tgan oy qarzi — rad, admin tasdig\'i ham o\'tkazmaydi', () => {
    const v = clearanceVerdict({ ...base, totalDebt: 200, unpaidMonths: ['2026-11', '2026-12'], confirmed: true })
    expect(v).toEqual({ ok: false, reason: 'debt', amount: 200, months: ['2026-11'] })
  })
  it('o\'zgaruvchan rejim va hujjatsiz tashkilot — tasdiq talab qilinadi', () => {
    expect(clearanceVerdict({ ...base, billingMode: 'variable' })).toMatchObject({ reason: 'needs_confirm', why: 'variable' })
    expect(clearanceVerdict({ ...base, hasDocuments: false })).toMatchObject({ reason: 'needs_confirm', why: 'no_documents' })
    expect(clearanceVerdict({ ...base, billingMode: 'variable', confirmed: true })).toEqual({ ok: true })
  })
})
