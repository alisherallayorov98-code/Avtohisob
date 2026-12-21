// Bir vaqtda ishlash to'qnashuvi — birlashtirish testlari (SEMENT dasturidan ko'chirilgan).
// Asosiy talab: PUL YO'QOLMASLIGI, qarz/kassa muvozanati buzilmasligi.
import { mergeStates, mergeTombstones } from './stateMerge'

const ids = (rows: any[]) => rows.map(r => r.id).sort()

describe('mergeStates', () => {
  test("boshqa xodim qo'shgan sotuv yo'qolmaydi", () => {
    const out = mergeStates(
      { sales_rows: [{ id: 1, tons: 5 }, { id: 2, tons: 3 }] },
      { sales_rows: [{ id: 1, tons: 5 }, { id: 3, tons: 7 }] }, [])
    expect(ids(out.sales_rows)).toEqual([1, 2, 3])
  })

  test("BITTA qarzga ikki xodim to'lov qilsa, ikkala to'lov ham saqlanadi", () => {
    const server = { debt_rows: [{ id: 10, amount: 5000000, paid: 1000000, payments: [{ id: 101, amount: 1000000 }] }] }
    const client = { debt_rows: [{ id: 10, amount: 5000000, paid: 2000000, payments: [{ id: 102, amount: 2000000 }] }] }
    const row = mergeStates(server, client, []).debt_rows[0]
    expect(row.payments).toHaveLength(2)
    expect(row.paid).toBe(3000000)
  })

  test('avans sarfi ikki tomondan birlashadi', () => {
    const server = { advance_rows: [{ id: 20, amount: 900000, used: 300000, usages: [{ id: 201, amount: 300000 }] }] }
    const client = { advance_rows: [{ id: 20, amount: 900000, used: 400000, usages: [{ id: 202, amount: 400000 }] }] }
    const row = mergeStates(server, client, []).advance_rows[0]
    expect(row.used).toBe(700000)
    expect(row.usages).toHaveLength(2)
  })

  test('xodim oyligi: workers.paid to\'lovlardan qayta hisoblanadi', () => {
    const server = { workers: [{ id: 5, name: 'Ali', paid: 1000000 }], salary_payments: [{ id: 501, workerId: 5, amount: 1000000 }] }
    const client = { workers: [{ id: 5, name: 'Ali', paid: 500000 }], salary_payments: [{ id: 502, workerId: 5, amount: 500000 }] }
    const out = mergeStates(server, client, [])
    expect(out.salary_payments).toHaveLength(2)
    expect(out.workers[0].paid).toBe(1500000)
  })

  test("o'chirilgan yozuv birlashtirish orqali QAYTA TIRILMAYDI", () => {
    const out = mergeStates(
      { cash_rows: [{ id: 1 }, { id: 2 }] }, { cash_rows: [{ id: 1 }] },
      [{ key: 'cash_rows', id: 2, at: Date.now() }])
    expect(ids(out.cash_rows)).toEqual([1])
  })

  test("tombstone bo'lmasa, clientda yo'q qator saqlanib qoladi", () => {
    const out = mergeStates({ cash_rows: [{ id: 1 }, { id: 2 }] }, { cash_rows: [{ id: 1 }] }, [])
    expect(ids(out.cash_rows)).toEqual([1, 2])
  })

  test("o'chirilgan qator boshqa bo'limdagi bir xil id ga ta'sir qilmaydi", () => {
    const out = mergeStates(
      { cash_rows: [{ id: 7 }], bank_rows: [{ id: 7 }] }, { cash_rows: [], bank_rows: [] },
      [{ key: 'cash_rows', id: 7, at: Date.now() }])
    expect(out.cash_rows).toEqual([])
    expect(ids(out.bank_rows)).toEqual([7])
  })

  test("clientda umuman yo'q bo'lim serverdan saqlanadi", () => {
    const out = mergeStates({ tickets: [{ id: 1, usedTonna: 5 }] }, { cash_rows: [] }, [])
    expect(out.tickets).toEqual([{ id: 1, usedTonna: 5 }])
  })

  test("to'lov ro'yxati o'zgarmagan bo'lsa paid tegilmaydi", () => {
    const row = { id: 1, amount: 500, paid: 0, payments: [] }
    expect(mergeStates({ debt_rows: [row] }, { debt_rows: [{ ...row }] }, []).debt_rows[0].paid).toBe(0)
  })

  test("uch xodim ketma-ket: hech kimning to'lovi yo'qolmaydi", () => {
    let server: any = { debt_rows: [{ id: 1, amount: 9000000, paid: 0, payments: [] }] }
    const mk = (payId: number, amount: number) => ({ debt_rows: [{ id: 1, amount: 9000000, paid: amount, payments: [{ id: payId, amount }] }] })
    for (const c of [mk(11, 1000000), mk(12, 2000000), mk(13, 3000000)]) server = mergeStates(server, c, [])
    expect(server.debt_rows[0].payments).toHaveLength(3)
    expect(server.debt_rows[0].paid).toBe(6000000)
  })

  test("marka → tur jadvali kalitlar bo'yicha birlashadi", () => {
    const out = mergeStates(
      { brand_type_map: { a: '450 Qoplik', b: '550 Qoplik' } },
      { brand_type_map: { b: '550 Rasipnoy', c: 'Sulfatsement' } }, [])
    expect(out.brand_type_map).toEqual({ a: '450 Qoplik', b: '550 Rasipnoy', c: 'Sulfatsement' })
  })

  test("boshqa obyekt bo'limlar birlashtirilmaydi (client g'olib)", () => {
    const out = mergeStates({ app_settings: { themeColor: 'red', x: 1 } }, { app_settings: { themeColor: 'blue' } }, [])
    expect(out.app_settings).toEqual({ themeColor: 'blue' })
  })
})

describe('mergeTombstones', () => {
  test('30 kundan eski tombstone tashlab yuboriladi', () => {
    const now = Date.now()
    const out = mergeTombstones(
      [{ key: 'cash_rows', id: 1, at: now - 31 * 24 * 3600 * 1000 }],
      [{ key: 'cash_rows', id: 2, at: now }], now)
    expect(out.map(t => t.id)).toEqual([2])
  })
})
