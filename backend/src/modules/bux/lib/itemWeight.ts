// Buxgalteriya / ETTN — tonnada o'lchanmaydigan tovarlar (taxta — m³, dona, litr) (pure).
// Tizimda miqdor (`quantity`) HAR DOIM tonna: mashina sig'imi, reyslar, hisobot shunga tayanadi. Fakturadagi birlik tonna bo'lmasa,
// og'irlikni odam kiritadi: `quantity` — tonna, `unitQty` — fakturadagi asl miqdor (Didox faylida va arxiv bilan solishtirishda shu).
// `unitQty` yo'q bo'lsa — tonna hali kiritilmagan: `quantity` asl birlikda turibdi va TTY yozilmaydi.

import { splitQty } from './ttyAnomaly'

export interface WeighItem { unitName?: string | null; quantity?: number | string | null; unitQty?: number | string | null }

// Faqat aniq tanilgan birliklar: PDF'dan buzilib o'qilgan sement birligi bloklanib qolmasin
const VOLUME = /куб|kub|^[мm]\s*[³3]$/i
const OTHER = /^(шт|штук[аи]?|дона|dona|сони|литр|litr|л|метр|metr|м|пог.*метр|мешок|мешк\S*|қоп|qop|упаковка|пачка|paket|комплект|komplekt|рулон|лист|кв.*метр|м²|m2)$/i

const num = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0 }
const r3 = (x: number) => Math.round(x * 1000) / 1000
const unit = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().replace(/\.$/, '')

/** Birligidan og'irligi bilinmaydigan tovar */
export const isUnweighable = (it: WeighItem) => { const u = unit(it.unitName); return VOLUME.test(u) || OTHER.test(u) }
/** Ko'rsatish uchun qisqa birlik nomi */
export const unitLabel = (it: WeighItem) => (VOLUME.test(unit(it.unitName)) ? 'm³' : unit(it.unitName) || 'tonna')
export const needsTons = (it: WeighItem) => isUnweighable(it) && !(num(it.unitQty) > 0)
export const invoiceNeedsTons = (inv: { items?: unknown }) => Array.isArray(inv.items) && inv.items.some(needsTons)

/** Fakturadagi asl miqdor (tonnali tovarda — tonnaning o'zi) */
export const nativeTotal = (it: WeighItem) => (num(it.unitQty) > 0 ? num(it.unitQty) : num(it.quantity))
/** Tovarning `tons` tonnasi asl birlikda qancha */
export function nativeOf(it: WeighItem, tons: number): number {
  const u = num(it.unitQty), q = num(it.quantity)
  if (!(u > 0) || !(q > 0)) return tons
  return Math.abs(tons - q) < 0.0005 ? u : r3(tons * u / q)
}

/** Umumiy og'irlik kiritildi: tonnasiz tovarlarga hajmi nisbatida bo'linadi, tonnali tovarlar o'zgarmaydi */
export function applyTons<T extends WeighItem>(items: T[], total: number): T[] {
  const idx = items.map((it, i) => (isUnweighable(it) ? i : -1)).filter(i => i >= 0)
  const parts = splitQty(total, idx.map(i => nativeTotal(items[i])))
  return items.map((it, i) => { const k = idx.indexOf(i); return k < 0 ? it : { ...it, unitQty: nativeTotal(it), quantity: parts[k] } })
}
