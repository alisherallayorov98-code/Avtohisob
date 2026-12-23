// Audit nazorat qoidalari. Eng muhimi: PUL CHIQIMI yoki TONNA o'tgan kun bilan kiritilsa — "critical".
import { analyze, diffState } from './audit'

const daysAgo = (n: number) => {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n)
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
}
const ev = (o: any) => ({ ts: Date.now(), action: 'create', coll: 'sales_rows', amount: 1000, changes: null, ...o })
const sev = (flags: any[], type: string) => (flags.find(f => f.type === type) || {}).severity

describe('analyze', () => {
  test('sotuv 5 kun oldingi sana bilan — critical', () => {
    expect(sev(analyze(ev({ recordDate: daysAgo(5) })), 'backdate-value')).toBe('critical')
  })
  test('naqd chiqim (manfiy) 4 kun orqaga — critical', () => {
    expect(sev(analyze(ev({ coll: 'cash_rows', amount: -500000, recordDate: daysAgo(4) })), 'backdate-value')).toBe('critical')
  })
  test('olingan tonna 3 kun orqaga — critical', () => {
    expect(sev(analyze(ev({ coll: 'recv_rows', recordDate: daysAgo(3) })), 'backdate-value')).toBe('critical')
  })
  test('kechagi yuk odatiy — bayroq yo\'q', () => {
    expect(analyze(ev({ coll: 'recv_rows', recordDate: daysAgo(1) }))).toEqual([])
    expect(analyze(ev({ coll: 'recv_rows', recordDate: daysAgo(0) }))).toEqual([])
  })
  test('2 kun orqaga — high', () => {
    expect(sev(analyze(ev({ recordDate: daysAgo(2) })), 'backdate-value')).toBe('high')
  })
  test('pul/tonnaga aloqasiz yozuv orqaga sana — medium', () => {
    const f = analyze(ev({ coll: 'customers', amount: 0, recordDate: daysAgo(5) }))
    expect(sev(f, 'backdate')).toBe('medium')
    expect(sev(f, 'backdate-value')).toBeUndefined()
  })
  test('sotuv sanasi orqaga surilsa — critical', () => {
    const f = analyze(ev({ action: 'update', recordDate: daysAgo(10), changes: [{ field: 'date', from: daysAgo(1), to: daysAgo(10) }] }))
    expect(sev(f, 'date-moved-back')).toBe('critical')
  })
  test('sana oldinga surilsa — date-changed high', () => {
    const f = analyze(ev({ action: 'update', recordDate: daysAgo(1), changes: [{ field: 'date', from: daysAgo(10), to: daysAgo(1) }] }))
    expect(sev(f, 'date-changed')).toBe('high')
    expect(sev(f, 'date-moved-back')).toBeUndefined()
  })
  test('mijoz sanasi orqaga — critical emas', () => {
    const f = analyze(ev({ action: 'update', coll: 'customers', amount: 0, recordDate: daysAgo(10), changes: [{ field: 'date', from: daysAgo(1), to: daysAgo(10) }] }))
    expect(sev(f, 'date-moved-back')).toBe('high')
  })
})

describe('diffState', () => {
  const user = { sub: 1, name: 'Ali', role: 'kassir' }
  test('yaratish / o\'zgartirish / o\'chirishni topadi', () => {
    const oldS = { cash_rows: [{ id: 1, amount: 100 }, { id: 2, amount: 50 }] }
    const newS = { cash_rows: [{ id: 1, amount: 80 }, { id: 3, amount: 10 }] }
    const out = diffState(oldS, newS, user)
    expect(out.map(e => e.action).sort()).toEqual(['create', 'delete', 'update'])
    expect(out.every(e => e.userName === 'Ali')).toBe(true)
  })
  test("o'zgarish bo'lmasa jurnal bo'sh", () => {
    const s = { cash_rows: [{ id: 1, amount: 100 }] }
    expect(diffState(s, JSON.parse(JSON.stringify(s)), user)).toEqual([])
  })
  test('ochilish qoldig\'i o\'zgarsa yoziladi', () => {
    const out = diffState({ cash_opening: { date: '01.01.2026', amount: 100 } }, { cash_opening: { date: '01.01.2026', amount: 999 } }, user)
    expect(out).toHaveLength(1)
    expect(out[0].coll).toBe('cash_opening')
  })
})

describe('olingan pulni bekor qilish rahbarga ko\'rinadi', () => {
  const user = { sub: 2, name: 'Kassir', role: 'kassir' }
  it('qarz to\'lovi kamaysa va avans o\'chsa belgi qo\'yiladi, to\'lov qo\'shilsa qo\'yilmaydi', () => {
    const debt = { id: 1, date: '01.12.2026', customer: 'A', amount: 100, paid: 60 }
    const [down] = diffState({ debt_rows: [debt] }, { debt_rows: [{ ...debt, paid: 10 }] }, user)
    expect(analyze(down).map(f => f.type)).toContain('payment-cancel')
    const [up] = diffState({ debt_rows: [debt] }, { debt_rows: [{ ...debt, paid: 90 }] }, user)
    expect(analyze(up).map(f => f.type)).not.toContain('payment-cancel')
    const [adv] = diffState({ advance_rows: [{ id: 5, date: '01.12.2026', customer: 'A', amount: 50 }] }, { advance_rows: [] }, user)
    expect(analyze(adv).map(f => f.type)).toContain('advance-cancel')
  })
})
