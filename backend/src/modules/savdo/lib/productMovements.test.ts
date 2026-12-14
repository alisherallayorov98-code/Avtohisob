import { buildMovementCard, MovementEvent } from './productMovements'

const E = (day: number, type: MovementEvent['type'], qty: number): MovementEvent =>
  ({ at: new Date(Date.UTC(2026, 11, day)), type, qty, doc: `${type}-${day}`, warehouseId: 'w' })

describe('buildMovementCard', () => {
  const events = [E(5, 'sale', -3), E(1, 'purchase', 10), E(7, 'sale_cancel', 3), E(9, 'inventory', -1)]

  it('vaqt bo\'yicha tartiblab, har qadamdan keyingi qoldiq', () => {
    const c = buildMovementCard(events)
    expect(c.rows.map(r => r.balance)).toEqual([10, 7, 10, 9])
    expect(c.opening).toBe(0)
    expect(c.closing).toBe(9)
    expect(c.inQty).toBe(13)
    expect(c.outQty).toBe(4)
  })

  it('davr: boshlang\'ich qoldiq oldingi harakatlardan', () => {
    const c = buildMovementCard(events, new Date(Date.UTC(2026, 11, 6)), new Date(Date.UTC(2026, 11, 8)))
    expect(c.opening).toBe(7)
    expect(c.rows).toHaveLength(1)
    expect(c.closing).toBe(10)
  })

  it('davrda harakat bo\'lmasa yakuniy = boshlang\'ich', () => {
    const c = buildMovementCard(events, new Date(Date.UTC(2026, 11, 20)))
    expect(c.rows).toHaveLength(0)
    expect(c.closing).toBe(9)
  })
})
