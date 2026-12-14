import { aggregateByProduct } from './productSalesReport'

const L = (saleId: string, productId: string, quantity: number, amount: number, cost: number) =>
  ({ saleId, productId, name: productId, sku: productId, unit: 'dona', quantity, amount, cost })

describe('aggregateByProduct', () => {
  it('miqdor, summa, sotuvlar soni, o\'rtacha narx va foyda', () => {
    const r = aggregateByProduct([
      L('s1', 'A', 4, 400, 300), L('s1', 'A', 2, 200, 150), L('s2', 'A', 4, 400, 300),
      L('s2', 'B', 1.5, 1000, 900),
    ])
    const a = r.items.find(x => x.productId === 'A')!
    expect(a.quantity).toBe(10)
    expect(a.amount).toBe(1000)
    expect(a.saleCount).toBe(2)
    expect(a.avgPrice).toBe(100)
    expect(a.profit).toBe(250)
    expect(r.totals.quantity).toBe(11.5)
    expect(r.totals.amount).toBe(2000)
    expect(r.items[0].productId).toBe('A') // summa bo'yicha kamayish (teng — miqdor)
  })

  it('bo\'sh ro\'yxat', () => {
    expect(aggregateByProduct([]).totals).toEqual({ products: 0, quantity: 0, amount: 0, cost: 0, profit: 0 })
  })
})
