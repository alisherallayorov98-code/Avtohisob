// PATCH /state: faqat o'zgargan yozuv (DB'siz). Misollar frontend testi bilan umumiy.
import cases from './__fixtures__/patch-cases.json'
import { applyChanges, deltaOf, mergeInto, pushLog, touchedBetween, touchedBy, touchedSince } from './statePatch'
import { patchNext } from './statePut'
import { diffState } from './audit'

const hash = async (p: string) => `$2b$hashed(${p})`
const put = async (old: any, changes: any[], role = 'admin', base = 1): Promise<any> => patchNext(old, base, changes, role, hash)

// Clientning farq topishi (frontend/lib/statePatch.js) — shu misollar uchun tayyor natija
const F: Record<string, any[]> = {
  0: [{ key: 'cash_rows', up: [{ id: 9, amount: -5 }] }],
  1: [{ key: 'recv_rows', set: [{ id: 1, f: { tons: 29 } }] }],
  2: [{ key: 'recv_rows', set: [{ id: 1, x: ['pending'] }] }],
  3: [{ key: 'debt_rows', set: [{ id: 1, l: { payments: { up: [{ id: 6, amount: 30 }] } } }] }],
  4: [{ key: 'debt_rows', set: [{ id: 1, l: { payments: { up: [{ id: 6, amount: 30 }] } } }] }],
  5: [{ key: 'advance_rows', set: [{ id: 1, l: { usages: { del: [2] } } }] }],
  6: [{ key: 'sales_rows', set: [{ id: 1, f: { tons: 7 } }] }],
  7: [{ key: 'cash_rows', del: [1] }],
  8: [{ key: 'app_settings', map: { f: { a: 2 } } }, { key: 'cement_types', list: { add: ['z'], del: ['x'] } }],
  9: [{ key: 'tickets', val: [{ id: 1 }] }, { key: 'app_settings', val: { a: 1 } }],
}

describe('applyChanges', () => {
  ;(cases as any[]).forEach((c, i) => test(c.name, () => { expect(applyChanges(c.server, F[i])).toEqual(c.want) }))
  test("noto'g'ri yoki xizmat bo'limi o'tkazib yuboriladi", () => {
    const s = { a: [{ id: 1 }], __wipedAt: 5 }
    expect(applyChanges(s, [{ key: '__wipedAt', val: 0 }, { key: 'constructor', up: [null] }, null, { val: 1 }, { key: '__proto__', val: { x: 1 } }]).__wipedAt).toBe(5)
    expect(({} as any).x).toBeUndefined()
  })
})

describe('patchNext — xavfsizlik qoidalari PUT bilan bir xil', () => {
  const old = () => ({
    workers: [{ id: 1, name: 'Admin', role: 'admin', password: '$2b$a', paid: 0 }, { id: 2, name: 'Kassir', role: 'kassir', password: '$2b$k', paid: 0 }],
    app_settings: { a: 1 }, salary_payments: [], tickets: [{ id: 9, usedTonna: 7, number: 'A' }], count_rows: [{ id: 1, actual: 5, fixTons: null }], cash_rows: [{ id: 1, amount: 5 }],
  })
  test('kassir rol, sozlama va sanashni o\'zgartirolmaydi', async () => {
    const r = await put(old(), [{ key: 'workers', set: [{ id: 2, f: { role: 'admin' } }] }, { key: 'app_settings', map: { f: { a: 9 } } },
      { key: 'count_rows', set: [{ id: 1, f: { fixTons: 3 } }], del: [1], up: [{ id: 5, fixTons: 2 }] }], 'kassir')
    expect(r.next.workers[1].role).toBe('kassir')
    expect(r.next.app_settings).toEqual({ a: 1 })
    expect(r.next.count_rows).toEqual([{ id: 1, actual: 5, fixTons: null }, { id: 5, fixTons: null, fixAt: null, fixBy: '' }])
  })
  test("parollar joyida qoladi, yangisi hash bo'ladi, usedTonna clientdan olinmaydi", async () => {
    const r = await put(old(), [{ key: 'workers', set: [{ id: 2, f: { password: 'yangi123', hasPassword: true } }] }, { key: 'tickets', set: [{ id: 9, f: { usedTonna: 0, number: 'B' } }] }])
    expect(r.next.workers.map((w: any) => w.password)).toEqual(['$2b$a', '$2b$hashed(yangi123)'])
    expect(r.next.tickets[0]).toEqual({ id: 9, usedTonna: 7, number: 'B' })
  })
  test("oylik to'lovi: xodimning to'langan summasi kim yozsa ham to'g'ri", async () => {
    const r = await put(old(), [{ key: 'salary_payments', up: [{ id: 3, workerId: 2, amount: 100 }] }], 'kassir')
    expect(r.next.workers[1].paid).toBe(100)
  })
  test("o'chirilgan yozuv tombstone bo'ladi va jurnalga tushadi", async () => {
    const o = old(), r = await put(o, [{ key: 'cash_rows', del: [1] }])
    expect(r.next.cash_rows).toEqual([])
    expect(r.next.__deleted[0]).toMatchObject({ key: 'cash_rows', id: 1 })
    expect(diffState(o, r.next).map(e => [e.coll, e.action])).toEqual([['cash_rows', 'delete']])
  })
  test('tozalashdan oldingi sahifa rad etiladi', async () => {
    const r = await put({ ...old(), __wipedAt: 500 }, [{ key: 'cash_rows', up: [{ id: 7 }] }], 'admin', 400)
    expect(r).toMatchObject({ ok: false, status: 409, reload: true })
  })
})

describe("o'zgarishlar jurnali", () => {
  test("orada boshqalar o'zgartirgan qatorlar topiladi", () => {
    let log: any = pushLog(undefined, 10, 11, { a: [1] })
    log = pushLog(log, 11, 12, { a: [2], b: '*' })
    expect(touchedSince(log, 10, 12)).toEqual({ a: [1, 2], b: '*' })
    expect(touchedSince(log, 11, 12)).toEqual({ a: [2], b: '*' })
    expect(touchedSince(log, 12, 12)).toEqual({})
    expect(touchedSince(log, 9, 12)).toBeNull()
    expect(touchedSince(undefined, 9, 12)).toBeNull()
    expect(touchedSince(log, 99, 12)).toBeNull()
  })
  test("juda katta saqlash va eskirgan yozuvlar jurnalni qisqartiradi", () => {
    const big = pushLog({ from: 1, to: 2, items: [{ v: 2, t: { a: [1] } }] }, 2, 3, { a: Array.from({ length: 5000 }, (_, i) => i) })
    expect(big).toEqual({ from: 3, to: 3, items: [] })
    // orada jurnalsiz (eski dastur) yozilgan bo'lsa, eski jurnalga ishonilmaydi
    const gap = pushLog({ from: 1, to: 2, items: [{ v: 2, t: { a: [1] } }] }, 5, 6, { a: [9] })
    expect(gap).toEqual({ from: 5, to: 6, items: [{ v: 6, t: { a: [9] } }] })
    expect(touchedSince({ from: 1, to: 2, items: [] }, 2, 5)).toBeNull()
    let log: any = undefined
    for (let v = 1; v <= 700; v++) log = pushLog(log, v, v + 1, { a: [v] })
    expect(log.items.length).toBe(500)
    expect(touchedSince(log, 100, 701)).toBeNull()
    expect((touchedSince(log, 699, 701) as any).a).toEqual([699, 700])
  })
  test('touchedBetween: kalit tartibi farqi o\'zgarish emas', () => {
    expect(touchedBetween({ a: [{ id: 1, x: 1 }, { id: 2 }], m: { q: 1 }, __l: 1 }, { a: [{ x: 1, id: 1 }, { id: 3 }], m: { q: 2 }, __l: 2 })).toEqual({ a: [3, 2], m: '*' })
  })
  test("javob: aynan saqlangan yangi qator qaytmaydi, rad etilgani haqiqiy holati bilan qaytadi", () => {
    const ch = [{ key: 'a', up: [{ id: 5, x: 1 }], set: [{ id: 1, f: { x: 9 } }], del: [2] }]
    const d = deltaOf({ a: [{ id: 1, x: 3 }, { id: 5, x: 1 }, { id: 7 }] }, mergeInto({ a: [7] }, touchedBy(ch)), ch)
    expect(d.rows.a).toEqual({ up: [{ id: 7 }, { id: 1, x: 3 }], del: [2] })
  })
})
