// Buxgalteriya / ETTN — Didox fakturalar RO'YXATI (Excel/CSV) dan faktura holati (pure).
// Didox hujjatlar arxivida (zip) holat YO'Q — rad etilgan/bekor qilingan faktura faqat ro'yxatdan bilinadi.
// Rad etilgan va bekor qilingan fakturaga TTY yozilmaydi: "TTY yozilmagan" ro'yxatiga kirmaydi, ETTN yaratilmaydi.
// Ustunlar sarlavha NOMIDAN (ru/uz) topiladi; STIR ustuni topilmasa — ma'lumotdan (9/14 raqamli, korxona STIR'i emas).

import { Cell, normDate, normNo } from './didoxReconcile'

export type DocStatus = 'signed' | 'pending' | 'draft' | 'rejected' | 'cancelled'
/** Bu holatdagi fakturaga TTY yozilmaydi */
export const NO_TTY_STATUSES: DocStatus[] = ['rejected', 'cancelled']

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  signed: 'Imzolangan', pending: 'Imzo kutilmoqda', draft: 'Qoralama', rejected: 'Rad etilgan', cancelled: 'Bekor qilingan',
}

/** Holat matni → holat; tanilmasa null */
export function docStatus(v: Cell): DocStatus | null {
  const t = String(v ?? '').toLowerCase()
  if (!t.trim()) return null
  if (/аннул|бекор|bekor|отозв|удал|o.?chiril|ўчирил|cancel|revok|annul/.test(t)) return 'cancelled'
  if (/отклон|отказ|рад\s*эт|rad\s*et|reject|declin/.test(t)) return 'rejected'
  if (/черновик|қоралама|коралама|qoralama|draft|не\s*отправ|saqlangan|сақланган/.test(t)) return 'draft'
  if (/не\s*подпис|ожида|кутил|kutil|pending|отправ|юборил|yuboril|waiting|imzolanmagan|имзоланмаган/.test(t)) return 'pending'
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
    const status = docStatus(r[cStatus])
    if (!number || !status) continue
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
  if (row.date) { const d = c.filter(i => i.invoiceDate === row.date); if (d.length || c.length > 1) c = d }
  return c.length === 1 ? c[0] : null
}
