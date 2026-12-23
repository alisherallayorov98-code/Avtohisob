// Holat ⇄ yozuvlar jadvali: ko'chirishda hech narsa yo'qolmasligi.
import { fixRowIds, joinState, ridOf, sameState, splitState } from './rowSplit'

const st = () => ({ app_settings: { a: 1 }, birja_closed: [{ ticket: 'x' }], cash_rows: [{ id: 2, amount: 5 }, { id: 1, amount: 7 }], tickets: [{ id: 'tk_1' }], __deleted: [{ key: 'a', id: 1 }], __log: { v: 1 } }) as any

test('ajratib, qayta yig\'ilsa aynan o\'sha holat va tartib', () => {
  const p = splitState(st())!
  expect(p.rows.map(r => [r.coll, r.rid])).toEqual([['cash_rows', '2'], ['cash_rows', '1'], ['tickets', '"tk_1"']])
  expect(p.rest).toEqual({ app_settings: { a: 1 }, birja_closed: [{ ticket: 'x' }], __deleted: [{ key: 'a', id: 1 }] })
  expect(sameState(st(), joinState(p.rest, p.rows))).toBe(true)
})
test('farqni sezadi: yozuv yo\'qolishi, tartib, qiymat', () => {
  const j = joinState(splitState(st())!.rest, splitState(st())!.rows)
  expect(sameState(st(), { ...j, cash_rows: j.cash_rows.slice(1) })).toBe(false)
  expect(sameState(st(), { ...j, cash_rows: [...j.cash_rows].reverse() })).toBe(false)
  expect(sameState(st(), { ...j, cash_rows: [{ id: 2, amount: 6 }, j.cash_rows[1]] })).toBe(false)
  expect(sameState(st(), { ...j, app_settings: {} })).toBe(false)
})
test('id\'siz yoki takror id\'li ro\'yxat ko\'chirilmaydi; tiklashda yangi id oladi', () => {
  expect(splitState({ cash_rows: [{ id: 1 }, { id: 1 }] })).toBeNull()
  expect(splitState({ cash_rows: [{ a: 1 }] })).toBeNull()
  const f = fixRowIds({ cash_rows: [{ id: 1, a: 1 }, { id: 1, a: 2 }, { a: 3 }] }).cash_rows
  expect(new Set(f.map((r: any) => r.id)).size).toBe(3)
  expect(f.map((r: any) => r.a)).toEqual([1, 2, 3])
})
test('5 va "5" boshqa yozuv', () => expect(ridOf(5)).not.toBe(ridOf('5')))
