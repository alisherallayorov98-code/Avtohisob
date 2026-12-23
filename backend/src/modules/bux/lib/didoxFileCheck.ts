// Buxgalteriya / ETTN — tayyor Didox TTN fayli qatorlarini oxirgi tekshirish va Didox qaytargan xato faylini o'qish (pure).
// Tekshiruv faylning O'ZI ustidan yuradi (kiruvchi ma'lumot emas): nima yozilgan bo'lsa, o'sha tekshiriladi —
// xato bo'lsa fayl umuman berilmaydi, Didox'da "o'tmay qoldi" bo'lib qaytmasin.

import { colIndex } from './didoxRows'

export type DCell = string | number | null | undefined
const s = (v: DCell) => String(v ?? '').trim()
const at = (r: DCell[], col: string) => s(r[colIndex(col)])

function validDmy(t: string): boolean {
  const m = t.match(/^(\d{2})\.(\d{2})\.(\d{4})$/)
  if (!m) return false
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]))
  return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 && +m[3] >= 2000 && +m[3] < 2100
}
const decimals = (t: string) => (t.split('.')[1] || '').length
const isNum = (t: string) => /^\d+(\.\d+)?$/.test(t)

type Kind = 'tin' | 'pinfl' | 'date' | 'text' | 'id' | 'num'
const DOC: [string, string, Kind][] = [
  ['A', 'TTY tartib raqami', 'id'], ['B', 'tashish turi', 'id'], ['C', 'TTY raqami', 'text'], ['D', 'TTY sanasi', 'date'],
  ['E', 'shartnoma raqami', 'text'], ['F', 'shartnoma sanasi', 'date'], ['G', "jo'natuvchi STIR", 'tin'], ['I', 'qabul qiluvchi STIR', 'tin'],
  ['K', 'ekspeditor STIR', 'tin'], ['M', 'tashuvchi STIR', 'tin'], ['S', 'buyurtmachi STIR', 'tin'], ['W', 'transport turi', 'id'],
  ['X', 'mashina raqami', 'text'], ['Y', 'mashina modeli', 'text'], ['AE', 'haydovchi JShShIR', 'pinfl'], ['AF', "mas'ul shaxs JShShIR", 'pinfl'],
  ['AG', 'yuk tartib raqami', 'id'], ['AH', 'yuklash viloyati', 'id'], ['AI', 'yuklash tumani', 'id'], ['AJ', 'yuklash manzili', 'text'],
  ['AN', 'tushirish viloyati', 'id'], ['AO', 'tushirish tumani', 'id'], ['AP', 'tushirish manzili', 'text'],
  ['BH', 'masofa', 'num'], ['BI', '1 km narxi', 'num'], ['BJ', 'tashish narxi', 'num'],
]

function bad(v: string, k: Kind): string | null {
  if (!v) return "bo'sh"
  if (k === 'tin') return /^(\d{9}|\d{14})$/.test(v) ? null : `9 yoki 14 raqam bo'lishi kerak ("${v}")`
  if (k === 'pinfl') return /^\d{14}$/.test(v) ? null : `14 raqam bo'lishi kerak ("${v}")`
  if (k === 'date') return validDmy(v) ? null : `sana noto'g'ri ("${v}")`
  if (k === 'id') return /^\d+$/.test(v) ? null : `faqat raqam bo'lishi kerak ("${v}")`
  if (k === 'num') return isNum(v) ? null : `son bo'lishi kerak ("${v}")`
  return null
}

export function checkDidoxRows(rows: DCell[][]): string[] {
  const errors: string[] = []
  const seen = new Set<string>()
  let tty = '', pos = 0
  rows.forEach((r, i) => {
    const e = (m: string) => errors.push(`TTY ${tty || `(${i + 1}-qator)`}: ${m}`)
    if (at(r, 'A')) {
      tty = at(r, 'C'); pos = 0
      const key = tty.toUpperCase()
      if (tty && seen.has(key)) e('bu raqam faylda ikki marta')
      seen.add(key)
      for (const [col, name, kind] of DOC) { const b = bad(at(r, col), kind); if (b) e(`${name} — ${b}`) }
      if (at(r, 'AA') && !at(r, 'AB')) e("tirkama modeli — bo'sh")
      const am = at(r, 'AM'); if (am && bad(am, 'pinfl')) e(`yuk jo'natuvchi mas'ul shaxs JShShIR — ${bad(am, 'pinfl')}`)
    } else {
      if (!tty) e("birinchi qatorda TTY ma'lumoti yo'q")
      if (DOC.some(([col]) => at(r, col))) e("TTY ma'lumoti tovar qatorida takrorlangan")
    }
    pos++
    const g = (m: string) => e(`${pos}-tovar: ${m}`)
    if (at(r, 'AX') !== String(pos)) g("tartib raqami noto'g'ri")
    if (!/^\d{17}$/.test(at(r, 'AZ'))) g(`IKPU 17 raqam bo'lishi kerak ("${at(r, 'AZ')}")`)
    if (!at(r, 'BA')) g("nomi — bo'sh")
    if (!/^\d+$/.test(at(r, 'BB'))) g("o'lchov birligi kodi — bo'sh yoki noto'g'ri")
    const q = at(r, 'BC'), p = at(r, 'BD'), sum = at(r, 'BE')
    if (!isNum(q) || !(Number(q) > 0)) g("miqdori noldan katta bo'lishi kerak")
    if (!isNum(p)) g("narxi noto'g'ri")
    else if (decimals(p) > 5) g("narxida verguldan keyin 5 xonadan ko'p")
    if (!isNum(sum)) g("summasi noto'g'ri")
    else if (Math.abs(Number(sum) - Number(q) * Number(p)) > 0.05) g("summasi miqdor × narxga teng emas")
    for (const c of ['BF', 'BG']) if (!isNum(at(r, c))) g("og'irligi noto'g'ri")
  })
  return [...new Set(errors)]
}

// ── Didox qaytargan xato fayli ──
// Didox xatoni qaysi ustunga yozishi bizga ma'lum emas — shuning uchun qaytgan fayl BIZ yozgan fayl bilan katakma-katak
// solishtiriladi: biz yozmagan gap (matn) — Didox xabari. Erkin matnli ustunlar (nom, manzil) hisobga olinmaydi.

export interface ReportRow { cells: DCell[]; notes: string[] }
const FREE_TEXT = new Set(['C', 'E', 'X', 'Y', 'AA', 'AB', 'AJ', 'AP', 'BA'].map(colIndex))
const isMessage = (v: string) => v.length >= 6 && /[A-Za-zА-Яа-яЎўҚқҒғҲҳЁё]{3}/.test(v)

/** Qatorlar TTY raqami bo'yicha guruhlanadi (davom qatorlarida raqam yo'q) */
export function groupByTty<T>(rows: T[], cells: (r: T) => DCell[]): Map<string, T[]> {
  const m = new Map<string, T[]>()
  let cur = ''
  for (const r of rows) {
    const no = at(cells(r), 'C').replace(/\s+/g, '').toUpperCase()
    if (no) cur = no
    if (!cur) continue
    const l = m.get(cur); if (l) l.push(r); else m.set(cur, [r])
  }
  return m
}

/** Bitta TTY uchun Didox xabari; topilmasa '' */
export function reportMessage(got: ReportRow[], ours: DCell[][], width: number): string {
  const known = new Set(ours.flatMap(r => r.map(s)).filter(Boolean))
  const out: string[] = []
  for (const r of got) {
    r.cells.forEach((c, i) => {
      const v = s(c)
      if (!isMessage(v) || known.has(v) || (i < width && FREE_TEXT.has(i))) return
      out.push(v)
    })
    out.push(...r.notes.map(n => n.trim()).filter(isMessage))
  }
  return [...new Set(out)].join('; ').replace(/\s+/g, ' ').slice(0, 500)
}
