// Buxgalteriya / ETTN — Didox fakturalar RO'YXATI (Excel/CSV) dan faktura holati (pure).
// Didox hujjatlar arxivida (zip) holat YO'Q — rad etilgan/bekor qilingan faktura faqat ro'yxatdan bilinadi.
// Rad etilgan va bekor qilingan fakturaga TTY yozilmaydi: "TTY yozilmagan" ro'yxatiga kirmaydi, ETTN yaratilmaydi.
// Ustunlar sarlavha NOMIDAN (ru/uz) topiladi; STIR ustuni topilmasa — ma'lumotdan (9/14 raqamli, korxona STIR'i emas).

import { invoiceNeedsTons } from './itemWeight'
import { Cell, normDate, normNo } from './didoxReconcile'

export type DocStatus = 'signed' | 'pending' | 'draft' | 'rejected' | 'cancelled' | 'unknown'
/** Bu holatdagi fakturaga TTY yozilmaydi */
export const NO_TTY_STATUSES: DocStatus[] = ['rejected', 'cancelled']

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  signed: 'Imzolangan', pending: 'Imzo kutilmoqda', draft: 'Qoralama', rejected: 'Rad etilgan', cancelled: 'Bekor qilingan', unknown: "Holati noma'lum",
}

/** Holat matni → holat; tanilmasa null */
export function docStatus(v: Cell): DocStatus | null {
  const t = String(v ?? '').toLowerCase()
  if (!t.trim()) return null
  if (/аннул|бекор|bekor|отозв|удал|o.?chiril|ўчирил|cancel|revok|annul|отмен|недейств|возвращ|расторг|qaytaril|қайтарил|haqiqiy\s*emas|ҳақиқий\s*эмас/.test(t)) return 'cancelled'
  if (/отклон|отказ|рад\s*эт|rad\s*et|reject|declin/.test(t)) return 'rejected'
  if (/черновик|қоралама|коралама|qoralama|draft|не\s*отправ|saqlangan|сақланган/.test(t)) return 'draft'
  if (/не\s*подпис|не\s*принят|не\s*подтвер|ожида|кутил|kutil|pending|отправ|юборил|yuboril|waiting|imzolanmagan|имзоланмаган/.test(t)) return 'pending'
  if (/подпис|имзолан|imzolan|принят|қабул|qabul|signed|accepted|tasdiq|тасдиқ/.test(t)) return 'signed'
  return null
}

export interface ListRow { number: string; date: string; buyerTin: string; status: DocStatus; statusText: string }

const digits = (v: Cell) => String(v ?? '').replace(/\D/g, '')
const text = (v: Cell) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

const H_STATUS = /статус|состояни|holat|ҳолат|status/
const H_NUMBER = /номер|raqam|рақам|№|number/
const H_NOT_NUMBER = /договор|контракт|shartnoma|шартнома|ттн|ттй|накладн|waybill|ид|id\b|инн|stir|стир/
const H_DATE = /дата|sana|сана|date/
const H_NOT_DATE = /договор|контракт|shartnoma|шартнома|созда|yaratil|подпис|imzo|отправ/
const H_BUYER = /покупат|xaridor|харидор|контрагент|получат|buyer|qabul\s*qiluvchi/
const H_SELLER = /продав|поставщ|sotuvchi|сотувчи|seller|отправит/
const H_TIN = /инн|stir|стир|tin|пинфл|jshshir/
const H_TYPE = /тип|вид|turi|тури|type/
const H_WAYBILL = /ттн|ттй|накладн|waybill|yuk\s*xati|юк\s*хати|товарно-транспорт/

/**
 * Didox fakturalar ro'yxati → qatorlar. Faktura ro'yxati bo'lmasa (TTY ro'yxati, boshqa jadval) — null.
 * Kiruvchi fakturalar (xaridor — korxonaning o'zi) va boshqa turdagi hujjatlar o'tkaziladi.
 */
export function parseInvoiceList(rows: Cell[][], companyTin: string): ListRow[] | null {
  const company = digits(companyTin)
  let hr = -1
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const cells = (rows[i] || []).map(text)
    if (cells.some(c => H_STATUS.test(c)) && cells.some(c => H_NUMBER.test(c) && !H_NOT_NUMBER.test(c))) { hr = i; break }
  }
  if (hr < 0) return null
  const head = (rows[hr] || []).map(text)
  // TTY ro'yxati (sarlavhada TTN/накладная bor, faktura yo'q) — bu funksiya uchun emas
  const headAll = head.join(' | ')
  if (H_WAYBILL.test(headAll) && !/фактур|faktura|фактура/.test(headAll)) return null
  const find = (ok: (c: string) => boolean) => head.findIndex(ok)
  // "№" / "п/п" — tartib raqami; faktura raqami "Номер / raqam" so'zli ustun
  let cNumber = find(c => /номер|raqam|рақам|number/.test(c) && !H_NOT_NUMBER.test(c))
  if (cNumber < 0) cNumber = find(c => /№/.test(c) && c.replace(/[№\s.]/g, '').length > 1 && !H_NOT_NUMBER.test(c))
  const cStatus = find(c => H_STATUS.test(c))
  const cDate = find(c => H_DATE.test(c) && !H_NOT_DATE.test(c))
  const cType = find(c => H_TYPE.test(c) && !H_STATUS.test(c))
  const cSeller = find(c => H_SELLER.test(c) && H_TIN.test(c))
  let cBuyer = find(c => H_BUYER.test(c) && H_TIN.test(c))
  const data = rows.slice(hr + 1).filter(r => r && r.some(c => String(c ?? '').trim()))
  if (cBuyer < 0) {
    // Ma'lumotdan: 9/14 raqamli, ko'pi korxona STIR'i bo'lmagan ustun
    let best = -1, hits = 0
    const width = Math.max(...data.map(r => r.length), head.length)
    for (let c = 0; c < width; c++) {
      if (c === cNumber || c === cSeller) continue
      const h = data.filter(r => [9, 14].includes(digits(r[c]).length) && digits(r[c]) !== company && String(r[c] ?? '').replace(/[\d\s]/g, '') === '').length
      if (h > hits) { hits = h; best = c }
    }
    if (hits >= Math.max(1, data.length * 0.5)) cBuyer = best
  }
  if (cNumber < 0 || cStatus < 0) return null

  const out: ListRow[] = []
  for (const r of data) {
    const number = String(r[cNumber] ?? '').trim()
    const rawStatus = String(r[cStatus] ?? '').trim()
    if (!number || !rawStatus) continue
    // Tanilmagan holat jimgina tashlab yuborilmaydi — 'unknown' bo'lib TTY yozishni to'xtatadi
    const status: DocStatus = docStatus(rawStatus) || 'unknown'
    if (cType >= 0) { const t = text(r[cType]); if (t && !/фактур|faktura/.test(t)) continue }
    const buyerTin = cBuyer >= 0 ? digits(r[cBuyer]) : ''
    if (company && buyerTin === company) continue // kiruvchi faktura
    if (company && cSeller >= 0 && digits(r[cSeller]) && digits(r[cSeller]) !== company) continue // boshqa korxona
    out.push({ number, date: cDate >= 0 ? normDate(r[cDate]) : '', buyerTin, status, statusText: String(r[cStatus] ?? '').trim().slice(0, 60) })
  }
  return out.length ? out : null
}

/** Ro'yxat qatori → saytdagi faktura: raqam + (sana) + (xaridor) — bittadan ortiq mos kelsa, bog'lanmaydi */
export function matchListRow<T extends { id: string; invoiceNumber: string; invoiceDate: string; buyerTin: string }>(row: ListRow, invoices: T[]): T | null {
  const no = normNo(row.number)
  let c = invoices.filter(i => normNo(i.invoiceNumber) === no)
  if (row.buyerTin) c = c.filter(i => i.buyerTin === row.buyerTin)
  if (row.date) c = c.filter(i => i.invoiceDate === row.date) // boshqa yildagi bir xil raqam holatni tasdiqlamasin
  return c.length === 1 ? c[0] : null
}

/** Holat shuncha soatdan eski bo'lsa — TTY yozishdan oldin ogohlantiriladi (to'xtatilmaydi) */
export const STATUS_FRESH_HOURS = 24
/** Ro'yxatdagi eng yangi hujjatdan shuncha kun o'tgan bo'lsa — ro'yxat eski (yuklangan payt emas, shu sana olinadi) */
const LIST_STALE_DAYS = 3

export const TONS_NEEDED = "Tovar tonnada emas (m³ yoki dona) — og'irligini kiriting: \"Tonnani kiriting\""

/**
 * Fakturaga TTY yozish mumkinmi (yangi fayl, qayta yuborish, mashina almashtirish — YAGONA qoida).
 * Faqat aniq sabab to'xtatadi: rad / bekor / qoralama / tushunarsiz holat, tonnasi kiritilmagan. null — mumkin.
 * Holati tekshirilmagan yoki eskirgani — `ttyStatusWarning` (ogohlantirish, tasdiq bilan o'tadi).
 */
export function ttyBlockReason(inv: { didoxDocStatus?: string | null; didoxDocStatusText?: string | null; didoxDocStatusAt?: Date | string | null; items?: unknown }): string | null {
  const st = inv.didoxDocStatus as DocStatus | null | undefined
  if (st === 'rejected' || st === 'cancelled') return `Didox'da ${DOC_STATUS_LABEL[st].toLowerCase()} — bunday fakturaga TTY yozilmaydi`
  if (st === 'draft') return "Didox'da qoralama — faktura hali yuborilmagan"
  if (st && st !== 'signed' && st !== 'pending') return `Didox holati tushunarsiz ("${inv.didoxDocStatusText || '?'}") — Didox'da tekshiring`
  if (invoiceNeedsTons(inv)) return TONS_NEEDED
  return null
}

/** Faktura Didox'da keyinroq rad/bekor qilingan bo'lishi mumkinligi — ogohlantirish matni yoki null */
export function ttyStatusWarning(inv: { didoxDocStatus?: string | null; didoxDocStatusAt?: Date | string | null }, now = Date.now()): string | null {
  if (!inv.didoxDocStatus) return "Didox holati tekshirilmagan — rad yoki bekor qilinmaganiga ishonch hosil qiling"
  const at = inv.didoxDocStatusAt ? new Date(inv.didoxDocStatusAt).getTime() : 0
  return now - at <= STATUS_FRESH_HOURS * 3600_000 ? null : "Didox holati eski ro'yxatdan olingan — keyin bekor qilinmaganiga ishonch hosil qiling"
}

/** Ro'yxat qaysi paytdagi holatni ko'rsatadi: eski fayl qayta yuklansa, holat "yangi" bo'lib qolmasin */
export function listAsOf(list: ListRow[], now = Date.now()): Date {
  const newest = list.reduce((m, r) => (r.date > m ? r.date : m), '')
  if (!newest) return new Date(0)
  return new Date(Math.min(now, Date.parse(`${newest}T00:00:00+05:00`) + (LIST_STALE_DAYS + 1) * 86400_000))
}

/**
 * Ro'yxat → har faktura uchun bitta holat. Bir fakturaga ziddiyatli qatorlar (biri bekor, biri imzolangan) — 'unknown':
 * qaysi biri amalda ekanini odam hal qiladi.
 */
export function resolveStatuses<T extends { id: string; invoiceNumber: string; invoiceDate: string; buyerTin: string }>(list: ListRow[], invoices: T[]) {
  const byNo = new Map<string, T[]>()
  for (const i of invoices) { const k = normNo(i.invoiceNumber); const l = byNo.get(k); if (l) l.push(i); else byNo.set(k, [i]) }
  const hits = new Map<string, ListRow[]>()
  let unmatched = 0
  for (const r of list) {
    const inv = matchListRow(r, byNo.get(normNo(r.number)) || [])
    if (!inv) { unmatched++; continue }
    const l = hits.get(inv.id); if (l) l.push(r); else hits.set(inv.id, [r])
  }
  const order: DocStatus[] = ['unknown', 'signed', 'pending', 'draft', 'rejected', 'cancelled']
  const out: { id: string; status: DocStatus; text: string }[] = []
  for (const [id, rows] of hits) {
    const voids = rows.filter(r => NO_TTY_STATUSES.includes(r.status))
    if (voids.length && voids.length < rows.length) { out.push({ id, status: 'unknown', text: `ziddiyatli: ${[...new Set(rows.map(r => r.statusText))].join(' / ')}`.slice(0, 60) }); continue }
    const best = [...rows].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))[0]
    out.push({ id, status: best.status, text: best.statusText })
  }
  return { statuses: out, unmatched }
}
