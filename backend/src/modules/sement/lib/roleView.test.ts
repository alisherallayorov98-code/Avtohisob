// Har xodimga faqat keragi: nima bormaydi va yozganda yashirin ma'lumot buzilmaydi.
import { allowedChanges, protect, viewDelta, viewFor } from './roleView'
import { patchNext, computePut } from './statePut'

const hash = async (p: string) => p
const st = () => ({
  workers: [{ id: 1, name: 'A', role: 'admin', salary: 9, paid: 3, phone: '1', password: '$2x' }],
  salary_payments: [{ id: 1, workerId: 1, amount: 3 }], supplier_payments: [{ id: 2, amount: 77 }], driver_trips: [{ id: 3, price: 5 }], driver_tariffs: [{ id: 1, prices: [5] }],
  recv_rows: [{ id: 10, tons: 30, pricePerTon: 620000 }],
  cash_rows: [{ id: 20, amount: 700, auto: true, sourceType: 'sale', sourceId: 40, desc: 'Ali' }, { id: 21, amount: -5, desc: 'Ijara' }],
  cash_opening: { date: '01.01.2026', amount: 100 }, expense_rows: [{ id: 5, amount: 8 }], sales_rows: [{ id: 40, tons: 1, pricePerTon: 700 }], debt_rows: [{ id: 50, amount: 9 }],
}) as any

describe('viewFor', () => {
  test('rahbar hammasini ko\'radi', () => { const s = st(); expect(viewFor('admin', s)).toBe(s) })
  test.each(['sotuvchi', 'kassir', 'omborchi', "noma'lum"])('%s: oylik, zavod puli va haydovchi puli bormaydi', role => {
    const v = viewFor(role, st())
    for (const k of ['salary_payments', 'supplier_payments', 'driver_trips', 'driver_tariffs']) expect(v[k]).toEqual([])
    expect(v.workers).toEqual([{ id: 1, name: 'A', role: 'admin' }])
  })
  test('sotuvchi zavod narxini ko\'rmaydi, kassani ko\'radi', () => {
    const v = viewFor('sotuvchi', st())
    expect(v.recv_rows).toEqual([{ id: 10, tons: 30 }])
    expect(v.cash_rows).toHaveLength(2)
  })
  test('omborchiga kassa puli bormaydi, faqat sotuv bog\'lanishi', () => {
    const v = viewFor('omborchi', st())
    expect(v.cash_rows).toEqual([{ id: 20, auto: true, sourceType: 'sale', sourceId: 40 }])
    expect(v.cash_opening.amount).toBe(0)
    expect(v.expense_rows).toEqual([])
    expect(JSON.stringify(viewDelta('omborchi', { rows: { cash_rows: { up: st().cash_rows, del: [9] }, expense_rows: { up: st().expense_rows, del: [] } }, vals: { cash_opening: st().cash_opening, workers: st().workers } })))
      .toBe('{"rows":{"cash_rows":{"up":[{"id":20,"auto":true,"sourceType":"sale","sourceId":40}],"del":[9]}},"vals":{"cash_opening":{"date":"","amount":0},"workers":[{"id":1,"name":"A","role":"admin"}]}}')
  })
})

describe('yozishda himoya', () => {
  test('eski sahifa (PUT) yashirin ma\'lumotsiz butun holatni yuborsa ham hech narsa yo\'qolmaydi', async () => {
    for (const role of ['sotuvchi', 'omborchi']) {
      const o = st(), r: any = await computePut({ oldState: o, currentVersion: 5, body: { ...JSON.parse(JSON.stringify(viewFor(role, o))), __baseVersion: 5 }, role, hash })
      const next = protect(role, o, r.next)
      for (const k of Object.keys(o)) expect({ k, v: [...[next[k]].flat()].sort((a: any, b: any) => a.id - b.id) }).toEqual({ k, v: [o[k]].flat() })
    }
  })
  test('omborchi sotuvni o\'chirsa puli ham o\'chadi, qo\'lda yozilgan xarajatga tegolmaydi', async () => {
    const o = st(), ch = allowedChanges('omborchi', [{ key: 'sales_rows', del: [40] }, { key: 'cash_rows', del: [20, 21], set: [{ id: 21, f: { amount: 0 } }] }, { key: 'salary_payments', del: [1] }])
    const next = protect('omborchi', o, ((await patchNext(o, 1, ch, 'omborchi', hash)) as any).next)
    expect(next.cash_rows).toEqual([o.cash_rows[1]])
    expect(next.sales_rows).toEqual([])
    expect(next.salary_payments).toEqual(o.salary_payments)
  })
  test('omborchi kassaga qo\'lda pul yozolmaydi, sotuvining puli esa yoziladi', async () => {
    const o = st(), n = [{ id: 90, amount: -5e6, desc: 'x' }, { id: 91, auto: true, sourceType: 'sale', sourceId: 95, amount: 7 }]
    const next = protect('omborchi', o, ((await patchNext(o, 1, [{ key: 'cash_rows', up: n }], 'omborchi', hash)) as any).next)
    expect(next.cash_rows.map((r: any) => r.id).sort()).toEqual([...o.cash_rows.map((r: any) => r.id), 91].sort())
  })
  test('sotuvchi yukni belgilaydi, zavod narxi joyida va uni o\'zgartirolmaydi', async () => {
    const o = st(), next = protect('sotuvchi', o, ((await patchNext(o, 1, [{ key: 'recv_rows', set: [{ id: 10, f: { toStock: 1, pricePerTon: 5 } }] }], 'sotuvchi', hash)) as any).next)
    expect(next.recv_rows).toEqual([{ id: 10, tons: 30, pricePerTon: 620000, toStock: 1 }])
  })
})
