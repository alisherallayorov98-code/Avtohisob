import { computeCustoms, allocate, toPurchaseDraft, CustomsCalcIn } from './customsCalc'

const base: CustomsCalcIn = {
  currency: 'USD', rate: 12800, freight: 0, dutyPct: 15, excisePct: 0, customsFeePct: 0.2,
  vatPct: 12, vatInCost: false, minWage: 1_000_000, otherCosts: [],
  lines: [{ name: 'Shina 315/80', quantity: 10, price: 200, unitWeightKg: 60, levyBasis: 'per_kg', levyPercent: 1, levyRateId: 'L1' }],
}

describe('customsCalc', () => {
  it('boj foizda, utilizatsiya kg bo\'yicha', () => {
    const r = computeCustoms(base)
    const l = r.lines[0]
    expect(l.goods).toBe(25_600_000)                // 10 × 200 × 12 800
    expect(l.duty).toBe(3_840_000)                  // 15%
    expect(l.vat).toBe(3_532_800)                   // (25.6M + 3.84M) × 12%
    expect(l.customsFee).toBe(51_200)               // 0.2%
    expect(l.weightKg).toBe(600)
    expect(l.levy).toBe(6_000_000)                  // 600 kg × 1% × 1 000 000
    // QQS tannarxga kirmaydi
    expect(l.total).toBe(25_600_000 + 3_840_000 + 51_200 + 6_000_000)
    expect(l.unitCost).toBe(3_549_120)
    expect(r.totals.customsPayable).toBe(3_840_000 + 3_532_800 + 51_200 + 6_000_000)
  })

  it('QQS tanlov bo\'yicha tannarxga qo\'shiladi', () => {
    const a = computeCustoms(base).totals.landed
    const b = computeCustoms({ ...base, vatInCost: true }).totals.landed
    expect(b - a).toBe(3_532_800)
  })

  it('transport va boshqa xarajat qiymat bo\'yicha aynan taqsimlanadi', () => {
    const r = computeCustoms({
      ...base, freight: 100, otherCosts: [{ label: 'Deklarant', amount: 1_000_001 }],
      lines: [
        { name: 'A', quantity: 1, price: 100 },
        { name: 'B', quantity: 2, price: 100 },
      ],
    })
    expect(r.totals.freight).toBe(1_280_000)
    expect(r.totals.other).toBe(1_000_001)
    expect(r.lines[1].freight).toBeCloseTo(r.lines[0].freight * 2, 0)
  })

  it('qator foizi umumiydan ustun, aralash foiz belgilanadi', () => {
    const r = computeCustoms({ ...base, lines: [
      { name: 'A', quantity: 1, price: 100 },
      { name: 'B', quantity: 1, price: 100, dutyPct: 0 },
    ] })
    expect(r.lines[0].duty).toBeGreaterThan(0)
    expect(r.lines[1].duty).toBe(0)
    expect(r.totals.mixedRates).toBe(true)
  })

  it('xatolar: kurs, og\'irlik, eng kam oylik', () => {
    expect(() => computeCustoms({ ...base, rate: 0 })).toThrow(/Kurs/)
    expect(() => computeCustoms({ ...base, lines: [{ ...base.lines[0], unitWeightKg: null }] })).toThrow(/og'irlig/)
    expect(() => computeCustoms({ ...base, minWage: 0 })).toThrow(/eng kam oylik/)
    expect(() => computeCustoms({ ...base, lines: [] })).toThrow()
  })

  it('UZS — kurs 1', () => {
    const r = computeCustoms({ ...base, currency: 'UZS', rate: 0, lines: [{ name: 'A', quantity: 2, price: 1000 }] })
    expect(r.lines[0].goods).toBe(2000)
  })

  it('allocate yig\'indisi aynan teng', () => {
    const parts = allocate(100, [1, 1, 1])
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100)
  })

  it('kirim qoralamasiga o\'tkazish', () => {
    const input = { ...base, lines: [{ ...base.lines[0], productId: 'p1' }] }
    const d = toPurchaseDraft(input, computeCustoms(input), { warehouseId: 'w1' })
    expect(d.lines).toHaveLength(1)
    expect(d.lines[0].levyRateId).toBe('L1')
    expect(d.costs.find(c => c.label.startsWith('Bojxona boji'))?.amount).toBe('3840000')
    expect(d.costs.some(c => c.label.startsWith('Import QQS'))).toBe(false)
  })
})
