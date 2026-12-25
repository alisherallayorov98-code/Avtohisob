// Buxgalteriya / ETTN — faktura miqdori ↔ TTY'lar (pure): yozilishi kerak bo'lgan qoldiq va tovarlarni reyslarga ANIQ taqsimlash.
// Tovarlar ketma-ket to'ldiriladi (avval 1-tovar tugaydi, keyin 2-si): har reys yig'indisi reys miqdoriga, har tovar yig'indisi
// fakturadagi miqdorga teng bo'ladi, ko'p tovarli TTY esa eng kam chiqadi.

import { InvoiceLike, Packaging, effectivePackaging } from './cargoType'
import { splitQty } from './ttyAnomaly'
import { ttyNoKey } from './invoiceTtyMatch'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const EPS = 0.0015

export interface ItemQty { i: number; mxik: string; qty: number }
export interface CoverTrip { quantity: number; ttnNumber: string; didoxStatus?: string | null }
export interface Coverage {
  /** Yangi TTY yoziladigan miqdor */
  target: number
  /** Mavjud TTY'lar saqlanadi, faqat qolgani yoziladi (Didox'da yuborilgani bor) */
  topUp: boolean
  /** Saytdagi saqlanadigan TTY'lar miqdori */
  kept: number
  /** Didox'ning o'zida yaratilgan (saytda yo'q) TTY'lar miqdori */
  didoxOnly: number
  didoxNumbers: string[]
}

/** Fakturaning qancha qismi hali TTY'siz */
export function coverageOf(inv: { quantity: number; ttyStatus?: string | null; ttyQty?: number | null; ttyNumbers?: unknown }, trips: CoverTrip[]): Coverage {
  const own = new Set(trips.map(t => ttyNoKey(String(t.ttnNumber))))
  const known = (Array.isArray(inv.ttyNumbers) ? inv.ttyNumbers : []).map(String)
  const inDidox = new Set(known.map(ttyNoKey))
  const didoxNumbers = known.filter(n => !own.has(ttyNoKey(n)))
  const sum = (l: CoverTrip[]) => r3(l.reduce((s, t) => s + (Number(t.quantity) || 0), 0))
  // Arxivda raqami ko'ringan reys belgisi hali "kutilmoqda" bo'lsa ham Didox'da bor — qayta yozilmaydi
  const sent = trips.filter(t => t.didoxStatus === 'sent' || (t.didoxStatus !== 'rejected' && inDidox.has(ttyNoKey(String(t.ttnNumber)))))
  const topUp = sent.length > 0
  const kept = topUp ? sum(trips) : 0
  let didoxOnly = 0
  if (didoxNumbers.length) didoxOnly = inv.ttyStatus === 'full' && !topUp ? inv.quantity : Math.max(0, r3((Number(inv.ttyQty) || 0) - sum(sent)))
  const target = r3(inv.quantity - kept - didoxOnly)
  return { target: target > EPS ? target : 0, topUp, kept, didoxOnly, didoxNumbers }
}

/** Har tovardan yozilmagan miqdor. kept — saqlanadigan TTY'lardagi tovarlar (biri noma'lum bo'lsa null — nisbat bo'yicha) */
export function remainingItems(itemQtys: number[], target: number, kept: ItemQty[] | null): number[] {
  const total = r3(itemQtys.reduce((s, q) => s + q, 0))
  if (Math.abs(total - target) <= EPS) return itemQtys.map(r3)
  if (kept) {
    const left = itemQtys.map((q, i) => r3(q - kept.filter(k => k.i === i).reduce((s, k) => s + k.qty, 0)))
    if (left.every(q => q >= -EPS) && Math.abs(left.reduce((s, q) => s + q, 0) - target) <= EPS * itemQtys.length) return left.map(q => Math.max(0, q))
  }
  return splitQty(target, itemQtys)
}

/** Reyslarga tovar biriktirish (bitta faktura). Sig'masa — null (chaqiruvchi eski, nisbat bo'yicha usulni ishlatadi) */
export function assignItems(inv: InvoiceLike & { items: { productMxik?: string | null; productName?: string | null; packaging?: string | null }[] }, remaining: number[], trips: { quantity: number; packaging: Packaging }[]): ItemQty[][] | null {
  const pool = remaining.map(r3)
  const out: ItemQty[][] = []
  for (const t of trips) {
    const all = inv.items.map((_, i) => i)
    const typed = t.packaging === 'any' ? all : all.filter(i => effectivePackaging(inv, inv.items[i]) === t.packaging)
    const idx = typed.length ? typed : all
    let left = r3(t.quantity)
    const row: ItemQty[] = []
    for (const i of idx) {
      if (left <= 0) break
      if (pool[i] <= 0) continue
      const q = r3(Math.min(left, pool[i]))
      row.push({ i, mxik: digits(inv.items[i].productMxik), qty: q })
      pool[i] = r3(pool[i] - q); left = r3(left - q)
    }
    if (!row.length || left > EPS) return null
    if (left > 0) row[row.length - 1].qty = r3(row[row.length - 1].qty + left) // yaxlitlash qoldig'i
    out.push(row)
  }
  return out
}

/** Reysda saqlangan tovarlar hozirgi fakturaga hali mosmi (faktura tahrirlangan bo'lishi mumkin); mos kelmasa undefined */
export function storedItemQty(raw: unknown, items: { productMxik?: string | null }[], quantity: number): ItemQty[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined
  const list = raw.map((x: any) => ({ i: Number(x?.i), mxik: String(x?.mxik ?? ''), qty: Number(x?.qty) }))
  if (list.some(x => !items[x.i] || digits(items[x.i].productMxik) !== x.mxik || !(x.qty > 0))) return undefined
  return Math.abs(list.reduce((s, x) => s + x.qty, 0) - quantity) <= EPS ? list : undefined
}

/** Mashina yuki va kunlik reys chegarasi (boshqa korxonadagi reyslar bilan) — bloklamaydi, tasdiq so'raladi */
export function loadWarnings(list: { vehicleId: string; plate: string; date: string; quantity: number; maxCapacity: number; maxDailyTrips: number }[], onDay: Record<string, Record<string, number>>, otherOnDay: Record<string, Record<string, number>>): string[] {
  const out: string[] = []
  const add = new Map<string, { n: number; x: (typeof list)[number] }>()
  for (const x of list) {
    if (x.maxCapacity > 0 && x.quantity > x.maxCapacity + 0.0005) out.push(`${x.plate}: bitta reysga ${x.quantity} t yozilgan, sig'imi ${x.maxCapacity} t`)
    const k = `${x.vehicleId}|${x.date}`
    const c = add.get(k); if (c) c.n++; else add.set(k, { n: 1, x })
  }
  for (const { n, x } of add.values()) {
    const own = (onDay[x.date]?.[x.vehicleId] || 0) + n, other = otherOnDay[x.date]?.[x.vehicleId] || 0
    if (own + other <= x.maxDailyTrips) continue
    out.push(`${x.plate}: ${x.date.split('-').reverse().join('.')} kuni ${own + other} ta reys bo'ladi${other ? ` (shundan ${other} tasi boshqa korxonangizda)` : ''}, kunlik chegarasi ${x.maxDailyTrips}`)
  }
  return [...new Set(out)]
}
