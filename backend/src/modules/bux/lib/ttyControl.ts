// Buxgalteriya / ETTN — "TTY nazorati": har TTY'ning Didox'dagi hayot yo'li (pure).
//   waiting  — fayl yaratilgan / qayta yuborilgan, Didox ro'yxatida hali tekshirilmagan
//   missing  — Didox ro'yxati shu sanani qamragan, lekin TTY topilmadi (o'tmay qolgan)
//   draft / rejected — Didox'da qoralama / rad etilgan;  sent — Didox'da bor (yoki qo'lda belgilangan)

import regions from './didoxRegions.json'
import { splitStreetHouse } from './streetHouse'

export type TtyState = 'sent' | 'draft' | 'rejected' | 'missing' | 'waiting'
export type TtyGroup = 'problem' | 'waiting' | 'sent'

export interface TtyLike {
  didoxStatus?: string | null
  didoxLookedAt?: Date | string | null
  createdAt?: Date | string | null
  retriedAt?: Date | string | null
}

export function ttyState(t: TtyLike): TtyState {
  if (t.didoxStatus === 'sent' || t.didoxStatus === 'draft' || t.didoxStatus === 'rejected') return t.didoxStatus
  return t.didoxLookedAt ? 'missing' : 'waiting'
}

export function ttyGroup(s: TtyState): TtyGroup {
  return s === 'sent' ? 'sent' : s === 'waiting' ? 'waiting' : 'problem'
}

export interface TripCheck extends TtyLike { didoxMismatch?: string | null; didoxQtyAt?: Date | string | null; fileLayout?: number | null }

/**
 * Yuborilgan-yuborilmaganidan qat'i nazar e'tibor talab qiladigan kamchiliklar:
 * faktura rad/bekor qilingan, Didox'dagi miqdor boshqa, eski tuzilishdagi ko'p tovarli fayl (Didox alohida TTY'larga bo'lgan).
 */
export function tripIssues(t: TripCheck, inv?: { didoxDocStatus?: string | null; itemRows?: number } | null): string[] {
  const out: string[] = []
  if (inv?.didoxDocStatus === 'cancelled' || inv?.didoxDocStatus === 'rejected') {
    out.push(`Faktura Didox'da ${inv.didoxDocStatus === 'cancelled' ? 'bekor qilingan' : 'rad etilgan'}, unga TTY yozilgan — Didox'da TTY'ni tekshirib, bekor qiling`)
  }
  if (t.didoxMismatch) out.push(t.didoxMismatch)
  else if ((t.fileLayout ?? 1) < 2 && (inv?.itemRows || 1) > 1 && !t.didoxQtyAt) {
    out.push(`${inv!.itemRows} xil tovarli, eski fayl: Didox'ga faqat 1-tovari o'tgan bo'lishi mumkin — shu raqamni Didox'da qidirib, tonnasini tekshiring. Kam bo'lsa, Didox'da bekor qilib, qayta yuboring`)
  }
  return out
}

/** Reys guruhi: kamchiligi bo'lsa — yuborilgan bo'lsa ham "Muammoli" */
export function tripGroup(t: TripCheck, inv?: Parameters<typeof tripIssues>[1]): TtyGroup {
  return tripIssues(t, inv).length ? 'problem' : ttyGroup(ttyState(t))
}

const q3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * Didox arxividagi shu TTY hujjatlari ↔ reys: hujjatlar soni, miqdor, tovar qatorlari. null — mos.
 * docs — raqam+sana+xaridor bo'yicha mos kelganlar (localId bo'yicha takrorsiz).
 */
export function waybillMismatch(quantity: number, itemRows: number, docs: { localId: string; products: { amount: number }[] }[]): string | null {
  const seen = new Set<string>()
  const uniq = docs.filter(d => { if (!d.localId) return true; if (seen.has(d.localId)) return false; seen.add(d.localId); return true })
  if (!uniq.length) return null
  const sums = uniq.map(d => q3(d.products.reduce((s, p) => s + p.amount, 0)))
  if (uniq.length > 1) return `Didox'da shu raqamli ${uniq.length} ta TTY bor (${sums.join(' + ')}), saytda bitta — ${q3(quantity)}`
  if (Math.abs(sums[0] - quantity) > 0.0015) return `Didox'da miqdor boshqa: ${sums[0]}, saytda ${q3(quantity)}`
  if (uniq[0].products.length < itemRows) return `Didox'da ${uniq[0].products.length} ta tovar qatori, saytda ${itemRows} ta`
  return null
}

/** Oxirgi yuborishdan (fayl yoki qayta yuborish) beri necha kun o'tdi — UZT kun bo'yicha */
export function waitingDays(t: TtyLike, today: string): number {
  const base = t.retriedAt || t.createdAt
  if (!base) return 0
  const d = new Date(new Date(base).getTime() + 5 * 3600_000).toISOString().slice(0, 10)
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 86400_000))
}

export type FixTarget = 'vehicle' | 'customer' | 'settings' | 'invoice'

/** Xato matni → uni qayerda tuzatish kerak (sahifaga havola uchun) */
export function fixTarget(msg: string): FixTarget {
  const m = msg.toLowerCase()
  if (/sozlamalar|korxona stir|yuklash|mas'ul shaxs|o'lchov birligi/.test(m)) return 'settings'
  if (/tushirish|manzil|tuman|ko'cha|uy raqami/.test(m)) return 'customer'
  if (/mashina|model|tirkama|tashuvchi|haydovchi|jshshir|davlat raqami/.test(m)) return 'vehicle'
  return 'invoice'
}

const REGIONS = regions as Record<string, number | null>

/**
 * Saqlangan Didox fayli qatoridan (AN — viloyat ID, AO — tuman ID, AP — "ko'cha, uy") SOATO manzilni tiklash.
 * Manzil saqlanmagan eski reyslarni qayta yuborish uchun; topilmasa null.
 */
export function reverseDidoxAddress(an: unknown, ao: unknown, ap: unknown): { oblastCode: string; rayonCode: string; street: string; house: string; addressText: string } | null {
  const reg = Number(an), dis = Number(ao)
  if (!(reg > 0) || !(dis > 0)) return null
  const oblastCode = `17${String(reg).padStart(2, '0')}`
  const key = Object.keys(REGIONS).find(k => k.startsWith(`${oblastCode}:`) && REGIONS[k] === dis)
  if (!key) return null
  const text = String(ap ?? '').trim()
  // AP'ni sayt o'zi yozgan (formatStreetHouse — aniq "ko'cha, uy"): oxirgi vergul bo'yicha, taxminsiz
  // ("…tumani …, 13-a-uy" kabi shakllarni umumiy ajratgich noto'g'ri bo'lardi)
  const i = text.lastIndexOf(',')
  const street = i > 0 ? text.slice(0, i).trim() : splitStreetHouse(text).street
  const house = i > 0 ? text.slice(i + 1).trim() : splitStreetHouse(text).house
  return { oblastCode, rayonCode: key.split(':')[1], street, house, addressText: text }
}

/**
 * Didox ro'yxati tekshirilgan TTY'lar (didoxLookedAt yoziladi): ro'yxat qamragan davrdagi (sana) TTY'lar.
 * Davr aniqlanmasa — faqat kamida bitta TTY'si topilgan fayllardagi TTY'lar (begona fayl "o'tmagan" bo'lib qolmasin).
 */
export function lookedAtTargets(
  trips: { id: string; date: string; batchId?: string | null }[],
  found: Record<string, string>,
  coverage: { from: string; to: string } | null,
): string[] {
  if (coverage) return trips.filter(t => t.date >= coverage.from && t.date <= coverage.to).map(t => t.id)
  const hitBatches = new Set(trips.filter(t => found[t.id] && found[t.id] !== 'missing').map(t => t.batchId || ''))
  return trips.filter(t => hitBatches.has(t.batchId || '')).map(t => t.id)
}
