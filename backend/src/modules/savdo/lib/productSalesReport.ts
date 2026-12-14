// Savdo — mahsulotlar bo'yicha sotuv hisoboti (pure): har mahsulot nechta (miqdor) va qanchaga
// sotildi, nechta sotuvda qatnashdi, o'rtacha narx, tannarx va foyda. Summalar QQSsiz (qator summasi).

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100
const r3 = (n: number): number => Math.round(n * 1000) / 1000

export interface ProductSaleLine {
  saleId: string
  productId: string
  name: string
  sku: string
  unit: string
  category?: string | null
  quantity: number
  amount: number
  cost: number
}

export interface ProductSalesRow {
  productId: string
  name: string
  sku: string
  unit: string
  category: string | null
  quantity: number
  saleCount: number
  amount: number
  avgPrice: number
  cost: number
  profit: number
}

export function aggregateByProduct(lines: ProductSaleLine[]) {
  const map = new Map<string, ProductSalesRow & { sales: Set<string> }>()
  for (const l of lines) {
    let r = map.get(l.productId)
    if (!r) {
      r = {
        productId: l.productId, name: l.name, sku: l.sku, unit: l.unit, category: l.category ?? null,
        quantity: 0, saleCount: 0, amount: 0, avgPrice: 0, cost: 0, profit: 0, sales: new Set(),
      }
      map.set(l.productId, r)
    }
    r.quantity += l.quantity
    r.amount += l.amount
    r.cost += l.cost
    r.sales.add(l.saleId)
  }
  const items: ProductSalesRow[] = [...map.values()].map(({ sales, ...r }) => ({
    ...r,
    quantity: r3(r.quantity), amount: r2(r.amount), cost: r2(r.cost), profit: r2(r.amount - r.cost),
    saleCount: sales.size, avgPrice: r.quantity > 0 ? r2(r.amount / r.quantity) : 0,
  })).sort((a, b) => b.amount - a.amount || b.quantity - a.quantity)
  const totals = {
    products: items.length,
    quantity: r3(items.reduce((s, r) => s + r.quantity, 0)),
    amount: r2(items.reduce((s, r) => s + r.amount, 0)),
    cost: r2(items.reduce((s, r) => s + r.cost, 0)),
    profit: r2(items.reduce((s, r) => s + r.profit, 0)),
  }
  return { items, totals }
}
