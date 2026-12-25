// Buxgalteriya / ETTN — bitta TTY Didox'ga ikki marta ketmasin (pure).
// Didox ro'yxatida topilmagani "yuborilmagan" degani EMAS: ro'yxat to'liq bo'lmasligi yoki fayldan oldin olingan bo'lishi mumkin.
// Shuning uchun Didox'ning o'zi rad etgan / xato qaytarganidan boshqa har qanday qayta yozish odam tasdig'ini talab qiladi.

import { ttyState, TtyLike } from './ttyControl'
import { ttyNoKey } from './invoiceTtyMatch'

export interface DupTrip extends TtyLike { ttnNumber: string; didoxErrorAt?: Date | string | null }

const ms = (d?: Date | string | null) => (d ? new Date(d).getTime() : 0)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Didox oxirgi yuborishdan KEYIN xato qaytargan — demak TTY yaratilmagan */
export const refusedByDidox = (t: DupTrip) => ms(t.didoxErrorAt) > 0 && ms(t.didoxErrorAt) >= Math.max(ms(t.retriedAt), ms(t.createdAt))

/** Qayta yozilsa Didox'da ikkita bo'lishi mumkinmi: sababi yoki null (xavfsiz). didoxNumbers — fakturaning arxivda ko'ringan TTY raqamlari */
export function duplicateReason(t: DupTrip, didoxNumbers: unknown): string | null {
  const st = ttyState(t)
  if (st === 'rejected') return null
  if (st === 'sent') return "Didox'da yuborilgan"
  if (st === 'draft') return "Didox'da qoralama turibdi — Didox'ning o'zida yuboring"
  if (refusedByDidox(t)) return null
  if (list(didoxNumbers).some(n => ttyNoKey(n) === ttyNoKey(t.ttnNumber))) return "Didox arxivida shu raqamli TTY bor"
  return st === 'missing'
    ? "yuklangan Didox ro'yxatida topilmadi, lekin ro'yxat to'liq bo'lmasligi mumkin — shu raqamni Didox'da qidiring"
    : "Didox'da bor-yo'qligi hali tekshirilmagan"
}

export interface SameDoc { id: string; invoiceNumber: string; invoiceDate: string; buyerTin: string; written?: boolean; ttyStatus?: string | null }
/** Bir xil raqam+sana+xaridorli boshqa nusxa: u ham tanlangan yoki unga TTY yozilgan bo'lsa — nusxalar soni bilan */
export function twinInvoices(selected: SameDoc[], all: SameDoc[]): SameDoc[] {
  const key = (i: SameDoc) => `${ttyNoKey(i.invoiceNumber)}|${i.invoiceDate}|${i.buyerTin}`
  const ids = new Set(selected.map(i => i.id))
  const by = new Map<string, SameDoc[]>()
  for (const i of all) by.set(key(i), [...(by.get(key(i)) || []), i])
  return selected.filter(i => (by.get(key(i)) || []).some(o => o.id !== i.id && (ids.has(o.id) || o.written || o.ttyStatus === 'full' || o.ttyStatus === 'partial')))
}

export interface VoidCover { ttyStatus: 'full' | 'partial' | 'none'; ttyQty: number; ttyNumbers: string[]; ttyVoidNumbers: string[] }
/** Didox'da bekor qilingan raqamlar qamrovdan chiqadi. leftQty — qolgan TTY'lar miqdori (raqam qolmasa 0) */
export function voidCover(inv: { quantity: number; ttyNumbers?: unknown; ttyVoidNumbers?: unknown }, numbers: string[], leftQty: number): VoidCover {
  const gone = new Set(numbers.map(ttyNoKey))
  const ttyNumbers = list(inv.ttyNumbers).filter(n => !gone.has(ttyNoKey(n)))
  const ttyQty = ttyNumbers.length ? Math.max(0, r3(leftQty)) : 0
  return {
    ttyNumbers, ttyQty,
    ttyStatus: ttyQty <= 0.0015 ? 'none' : ttyQty >= inv.quantity - 0.0015 ? 'full' : 'partial',
    ttyVoidNumbers: [...new Set([...list(inv.ttyVoidNumbers), ...numbers])],
  }
}
