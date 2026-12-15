// Buxgalteriya / ETTN — yuk turi: qopli (bag) yoki sochma (bulk) sement.
// Sochma sement faqat sementovozda (cargoType = 'bulk') tashiladi.
// AvtoETTN desktop ilovasidagi cargo-type.js bilan bir xil qoida.

export type Packaging = 'bag' | 'bulk' | 'any'
export type CargoType = 'bag' | 'bulk' | 'any'

const BULK_RE = /рассып|сочма|навал|наливн|балк|цементовоз|цемент?овоз|sement?ovoz|rassip|sochma|navalom|bulk/i
const BAG_RE = /мешк|мешок|қоп|коп[ли]|тарал|qop|bag|упаков/i

export interface InvoiceItemLike { productName?: string | null; quantity?: number | string | null; packaging?: string | null }
export interface InvoiceLike { packaging?: string | null; items?: InvoiceItemLike[] | null; productName?: string | null; quantity?: number | string | null }

/** Tovar nomidan qadoq turini aniqlash */
export function detectPackaging(name: unknown): 'bag' | 'bulk' | 'unknown' {
  const s = String(name || '')
  if (BULK_RE.test(s)) return 'bulk'
  if (BAG_RE.test(s)) return 'bag'
  return 'unknown'
}

/** Tovarning amaldagi turi: fakturada qo'lda belgilangan > nomidan aniqlangan > 'any' */
export function effectivePackaging(invoice: InvoiceLike | null | undefined, item: InvoiceItemLike | null | undefined): Packaging {
  const manual = invoice?.packaging
  if (manual === 'bag' || manual === 'bulk') return manual
  const p = item?.packaging || detectPackaging(item?.productName)
  return p === 'bag' || p === 'bulk' ? p : 'any'
}

/** Mashina shu yukni tashiy oladimi */
export function vehicleFits(vehicle: { cargoType?: string | null }, packaging: Packaging): boolean {
  const t = vehicle.cargoType || 'any'
  if (packaging === 'bulk') return t === 'bulk'
  if (packaging === 'bag') return t !== 'bulk'
  return true
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Faktura tovarlarini tur bo'yicha guruhlaydi */
export function packagingGroups(invoice: InvoiceLike): { packaging: Packaging; quantity: number }[] {
  const items = invoice.items && invoice.items.length
    ? invoice.items
    : [{ productName: invoice.productName, quantity: invoice.quantity }]
  const map = new Map<Packaging, number>()
  for (const it of items) {
    const p = effectivePackaging(invoice, it)
    map.set(p, (map.get(p) || 0) + (Number(it.quantity) || 0))
  }
  if (!invoice.items || !invoice.items.length) map.set([...map.keys()][0], Number(invoice.quantity) || 0)
  return [...map.entries()].map(([packaging, quantity]) => ({ packaging, quantity: r3(quantity) }))
}
