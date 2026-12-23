import { coverageOf, remainingItems, assignItems, storedItemQty, loadWarnings } from './tripItems'
import { bulkAutoDispatch } from './splitter'
import { itemsOf, buildDidoxRows, colIndex } from './didoxRows'

const M = '02523002001236004', N = '02523002001236011'
const inv = { items: [{ productMxik: M, productName: 'A' }, { productMxik: N, productName: 'B' }, { productMxik: M, productName: 'C' }] }

describe('coverageOf — qancha yozish kerak', () => {
  it("Didox'da qisman TTY bor — faqat qolgani", () => {
    expect(coverageOf({ quantity: 30, ttyStatus: 'partial', ttyQty: 10, ttyNumbers: ['5-1'] }, [])).toMatchObject({ target: 20, topUp: false, didoxOnly: 10 })
  })
  it("Didox'da to'liq — 0", () => {
    expect(coverageOf({ quantity: 30, ttyStatus: 'full', ttyQty: 29.9, ttyNumbers: ['5-1'] }, []).target).toBe(0)
  })
  it('saytda yuborilgani bor — mavjudlari saqlanib, qolgani; ttyQty ikki marta ayirilmaydi', () => {
    const t = [{ quantity: 10, ttnNumber: '5-1', didoxStatus: 'sent' }, { quantity: 5, ttnNumber: '5-2' }]
    expect(coverageOf({ quantity: 30, ttyStatus: 'partial', ttyQty: 10, ttyNumbers: ['5-1'] }, t)).toMatchObject({ target: 15, topUp: true, kept: 15, didoxOnly: 0 })
    expect(coverageOf({ quantity: 30, ttyStatus: 'partial', ttyQty: 18, ttyNumbers: ['5-1', '5-9'] }, t)).toMatchObject({ target: 7, didoxOnly: 8 })
  })
  it('yuborilmagan TTY qayta yoziladi — butun miqdor', () => {
    expect(coverageOf({ quantity: 30 }, [{ quantity: 30, ttnNumber: '5-1' }])).toMatchObject({ target: 30, topUp: false })
  })
})

describe('assignItems', () => {
  it('har reys ham, har tovar ham aniq yopiladi', () => {
    const q = [12.345, 7.655, 10]
    const r = assignItems(inv, q, [{ quantity: 15, packaging: 'any' }, { quantity: 15, packaging: 'any' }])!
    expect(r.map(x => Number(x.reduce((s, y) => s + y.qty, 0).toFixed(3)))).toEqual([15, 15])
    q.forEach((want, i) => expect(r.flat().filter(x => x.i === i).reduce((s, x) => s + x.qty, 0)).toBeCloseTo(want, 6))
  })
  it('tasodifiy: hech qachon ortiqcha yoki kam yozilmaydi', () => {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (let k = 0; k < 300; k++) {
      const q = [1, 2, 3].map(() => Math.round(rnd() * 40000 + 1) / 1000)
      let left = Math.round(q.reduce((a, b) => a + b, 0) * 1000); const trips = []
      while (left > 0) { const t = Math.min(left, Math.round(rnd() * 30000 + 1)); trips.push({ quantity: t / 1000, packaging: 'any' as const }); left -= t }
      const r = assignItems(inv, q, trips)!
      trips.forEach((t, i) => expect(r[i].reduce((a, x) => a + x.qty, 0)).toBeCloseTo(t.quantity, 6))
      q.forEach((want, i) => expect(r.flat().filter(x => x.i === i).reduce((a, x) => a + x.qty, 0)).toBeCloseTo(want, 6))
    }
  })
  it("sig'masa null; qopli reysga sochma tovar tushmaydi", () => {
    expect(assignItems(inv, [1, 1, 1], [{ quantity: 5, packaging: 'any' }])).toBeNull()
    const mix = { items: [{ productMxik: M, productName: 'цемент в мешках' }, { productMxik: N, productName: 'цемент навалом' }] }
    expect(assignItems(mix, [10, 20], [{ quantity: 20, packaging: 'bulk' }, { quantity: 10, packaging: 'bag' }])!.map(x => x[0].i)).toEqual([1, 0])
  })
  it('qoldiq tovarlar: saqlangan TTYlardan ayiriladi, nomalum bolsa nisbat', () => {
    expect(remainingItems([10, 20], 15, [{ i: 0, mxik: M, qty: 10 }, { i: 1, mxik: N, qty: 5 }])).toEqual([0, 15])
    expect(remainingItems([10, 20], 15, null)).toEqual([5, 10])
  })
  it('saqlangan tovar faktura ozgarsa ishlatilmaydi', () => {
    expect(storedItemQty([{ i: 0, mxik: M, qty: 5 }], inv.items, 5)).toHaveLength(1)
    expect(storedItemQty([{ i: 0, mxik: N, qty: 5 }], inv.items, 5)).toBeUndefined()
    expect(storedItemQty([{ i: 0, mxik: M, qty: 5 }], inv.items, 6)).toBeUndefined()
    expect(storedItemQty(null, inv.items, 5)).toBeUndefined()
  })
  it('Excel qatorlari biriktirilgan tovarlardan', () => {
    const a: any = {
      invoice: { id: 'x', invoiceNumber: '5', invoiceDate: '2026-12-20', buyerTin: '305123456', quantity: 30, items: [{ productName: 'A', productMxik: M, quantity: 10, price: 5 }, { productName: 'B', productMxik: N, quantity: 20, price: 7 }] },
      vehicle: { plateNumber: '01A111AA' }, quantity: 12, packaging: 'any', address: { oblastCode: '1726', rayonCode: '13', street: 'A', house: '1' }, itemQty: [{ i: 1, mxik: N, qty: 12 }],
    }
    expect(itemsOf(a)).toHaveLength(1)
    const { rows } = buildDidoxRows([a], { companyTin: '111111111' })
    expect(rows).toHaveLength(1)
    expect([rows[0][colIndex('BA')], rows[0][colIndex('BC')], rows[0][colIndex('BD')], rows[0][colIndex('AX')]]).toEqual(['B', 12, 7, 1])
  })
})

describe('taqsimot va chegara', () => {
  it('oxirgi qoldiqqa eng kichik yetadigan mashina', () => {
    const f = [{ id: 'k', maxCapacity: 10 }, { id: 'o', maxCapacity: 20 }, { id: 'b', maxCapacity: 30 }]
    expect(bulkAutoDispatch([{ id: 'i', quantity: 38 }], f, {}, '2026-12-23').allocations.map(a => a.vehicleId)).toEqual(['b', 'k'])
  })
  it('boshqa korxonada band mashina oxirida olinadi, lekin limiti kamaymaydi', () => {
    const f = [{ id: 'a', maxCapacity: 30, maxDailyTrips: 1 }, { id: 'b', maxCapacity: 30, maxDailyTrips: 1 }]
    expect(bulkAutoDispatch([{ id: 'i', quantity: 60 }], f, {}, '2026-12-23', { a: 1 }).allocations.map(x => x.vehicleId)).toEqual(['b', 'a'])
  })
  it('loadWarnings', () => {
    const x = { vehicleId: 'v', plate: '01A', date: '2026-12-20', quantity: 20, maxCapacity: 30, maxDailyTrips: 2 }
    expect(loadWarnings([x], { '2026-12-20': { v: 1 } }, {})).toEqual([])
    expect(loadWarnings([x], { '2026-12-20': { v: 1 } }, { '2026-12-20': { v: 1 } })[0]).toContain('boshqa korxonangizda')
    expect(loadWarnings([{ ...x, quantity: 31 }], {}, {})[0]).toContain("sig'imi 30")
  })
})
