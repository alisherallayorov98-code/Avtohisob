import { buildReconciliation, ReconEvent } from './savdoReconciliation'

const ev = (at: string, kind: 'sale' | 'payment', amount: number): ReconEvent =>
  ({ at: new Date(at), kind, amount, doc: kind === 'sale' ? 'S' : 'P', note: '' })

describe('buildReconciliation', () => {
  const events = [
    ev('2026-10-05T10:00:00Z', 'sale', 1000),
    ev('2026-10-20T10:00:00Z', 'payment', 400),
    ev('2026-11-03T10:00:00Z', 'sale', 500),
    ev('2026-11-10T10:00:00Z', 'payment', 300),
    ev('2026-12-01T10:00:00Z', 'payment', 900),
  ]

  it('davrsiz — butun tarix, qoldiq yuritiladi', () => {
    const r = buildReconciliation(events)
    expect(r.opening).toBe(0)
    expect(r.debit).toBe(1500)
    expect(r.credit).toBe(1600)
    expect(r.closing).toBe(-100) // avans
    expect(r.rows.map(x => x.balance)).toEqual([1000, 600, 1100, 800, -100])
  })

  it('davr — boshlang\'ich qoldiq oldingi harakatlardan, keyingilari kiritilmaydi', () => {
    const r = buildReconciliation(events, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-30T23:59:59Z'))
    expect(r.opening).toBe(600)
    expect(r.rows).toHaveLength(2)
    expect(r.debit).toBe(500)
    expect(r.credit).toBe(300)
    expect(r.closing).toBe(800)
  })

  it('bir vaqtdagi naqd sotuv va to\'lov — avval sotuv', () => {
    const r = buildReconciliation([ev('2026-12-01T10:00:00Z', 'payment', 200), ev('2026-12-01T10:00:00Z', 'sale', 200)])
    expect(r.rows.map(x => x.kind)).toEqual(['sale', 'payment'])
    expect(r.rows.map(x => x.balance)).toEqual([200, 0])
  })

  it('harakatsiz davr — boshlang\'ich = yakuniy', () => {
    const r = buildReconciliation(events, new Date('2027-01-01T00:00:00Z'))
    expect(r.rows).toHaveLength(0)
    expect(r.opening).toBe(-100)
    expect(r.closing).toBe(-100)
  })
})
