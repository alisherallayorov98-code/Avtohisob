import { computeCostCalc, parseCalcInput, rateOf } from './costCalc'

const base = {
  currencies: [{ code: 'USD', rate: 12800 }, { code: 'CNY', rate: 1800 }],
  allocBy: 'value' as const,
  showIn: 'USD',
}

describe('computeCostCalc', () => {
  it('bir valyuta, xarajatsiz — narx × kurs', () => {
    const r = computeCostCalc({ ...base, lines: [{ name: 'Shina', quantity: 10, price: 50, currency: 'USD' }], costs: [] })
    expect(r.lines[0].unitCost).toBe(640000)
    expect(r.grandTotal).toBe(6400000)
    expect(r.showRate).toBe(12800)
  })

  it('har xil valyutadagi narx va xarajatlar so\'mga aylanadi, yig\'indi aniq', () => {
    const r = computeCostCalc({
      ...base,
      lines: [
        { name: 'A', quantity: 10, price: 50, currency: 'USD' },   // 6 400 000
        { name: 'B', quantity: 20, price: 100, currency: 'CNY' },  // 3 600 000
      ],
      costs: [
        { label: 'Transport', amount: 1000, currency: 'USD', mode: 'total' },   // 12 800 000
        { label: 'Bojxona', amount: 2000000, currency: 'UZS', mode: 'total' },
      ],
    })
    expect(r.goodsTotal).toBe(10000000)
    expect(r.costsTotal).toBe(14800000)
    expect(r.grandTotal).toBe(24800000)
    expect(r.lines[0].extraCost + r.lines[1].extraCost).toBe(14800000)
    // qiymat bo'yicha: 64% / 36%
    expect(r.lines[0].extraCost).toBe(9472000)
    expect(r.lines[0].unitCost).toBe(640000 + 947200)
  })

  it('birlikka xarajat har qatorga miqdoriga qarab tushadi', () => {
    const r = computeCostCalc({
      ...base,
      lines: [{ name: 'A', quantity: 4, price: 1000, currency: 'UZS' }, { name: 'B', quantity: 6, price: 1000, currency: 'UZS' }],
      costs: [{ label: 'Sertifikat', amount: 1, currency: 'USD', mode: 'per_unit' }],
    })
    expect(r.lines[0].extraCost).toBe(51200)
    expect(r.lines[1].extraCost).toBe(76800)
    expect(r.totalQty).toBe(10)
  })

  it('miqdor bo\'yicha taqsimlash', () => {
    const r = computeCostCalc({
      ...base, allocBy: 'quantity',
      lines: [{ name: 'A', quantity: 1, price: 900, currency: 'UZS' }, { name: 'B', quantity: 3, price: 10, currency: 'UZS' }],
      costs: [{ label: 'X', amount: 400, currency: 'UZS', mode: 'total' }],
    })
    expect(r.lines.map(l => l.extraCost)).toEqual([100, 300])
  })

  it('kursi yo\'q valyuta — xato', () => {
    expect(() => computeCostCalc({ ...base, lines: [{ name: 'A', quantity: 1, price: 1, currency: 'EUR' }], costs: [] })).toThrow(/EUR/)
  })

  it('showIn UZS bo\'lsa qo\'shimcha valyuta ko\'rsatilmaydi', () => {
    const r = computeCostCalc({ ...base, showIn: 'UZS', lines: [{ name: 'A', quantity: 1, price: 1, currency: 'UZS' }], costs: [] })
    expect(r.showRate).toBe(0)
  })
})

describe('rateOf', () => {
  it('UZS doim 1, kichik harf ham ishlaydi', () => {
    expect(rateOf([], 'uzs')).toBe(1)
    expect(rateOf([{ code: 'USD', rate: 12000 }], 'usd')).toBe(12000)
    expect(rateOf([], 'USD')).toBe(0)
  })
})

describe('parseCalcInput', () => {
  it('tozalaydi va standart qiymatlarni qo\'yadi', () => {
    const p = parseCalcInput({
      currencies: [{ code: 'usd', rate: '12800' }, { code: 'UZS', rate: 1 }, { code: '', rate: '' }],
      lines: [{ name: ' Shina 315/80 ', quantity: '10', price: '50', currency: 'usd' }],
      costs: [{ label: '', amount: '100', currency: '', mode: 'x' }],
    })
    expect(p.currencies).toEqual([{ code: 'USD', rate: 12800 }])
    expect(p.lines[0]).toEqual({ name: 'Shina 315/80', quantity: 10, price: 50, currency: 'USD' })
    expect(p.costs[0]).toEqual({ label: 'Xarajat', amount: 100, currency: 'UZS', mode: 'total' })
    expect(p.allocBy).toBe('value')
  })

  it('noto\'g\'ri qiymatlarni rad etadi', () => {
    expect(() => parseCalcInput({ lines: [] })).toThrow()
    expect(() => parseCalcInput({ lines: [{ name: 'A', quantity: 0, price: 1 }] })).toThrow(/miqdor/)
    expect(() => parseCalcInput({ lines: [{ name: '', quantity: 1, price: 1 }] })).toThrow(/nomini/)
    expect(() => parseCalcInput({ currencies: [{ code: 'USD', rate: 0 }], lines: [{ name: 'A', quantity: 1, price: 1 }] })).toThrow(/kursi/)
    expect(() => parseCalcInput({ currencies: [{ code: 'USD', rate: 1 }, { code: 'usd', rate: 2 }], lines: [{ name: 'A', quantity: 1, price: 1 }] })).toThrow(/ikki/)
  })
})
