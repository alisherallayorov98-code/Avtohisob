// Buxgalteriya / ETTN — Didox/Roaming hisob-faktura PDF matnidan ma'lumot ajratish (pure).
// AvtoETTN pdf-parser.js porti: PDF → matn (controller, pdf-parse) → shu funksiya.

import { detectPackaging } from './cargoType'

export interface ParsedItem {
  /** Sotuvchi yozgan haqiqiy tovar nomi ("Маҳсулот номи" ustuni) */
  productName: string
  /** MXIK katalog nomi ("Ягона электрон миллий каталог … коди ва номи") — haqiqiy nom topilmasa shu ishlatiladi */
  catalogName?: string
  productMxik: string
  packaging: 'bag' | 'bulk' | 'unknown'
  unitName: string
  quantity: number
  price: number
  vatRate: number
  vatSum: number
  totalSum: number
}

export interface ParsedInvoice {
  roamingId: string
  didoxId: string
  invoiceNumber: string
  invoiceDate: string
  /** Sotuvchi STIR'i — faktura boshqa korxonaga yuklanib qolmasligi uchun; topilmasa '' */
  sellerTin: string
  buyerTin: string
  buyerName: string
  /** Fakturadagi xaridor manzili (yuridik) — tushirish manzili taklifi uchun */
  buyerAddress: string
  /** Xaridor rekvizitlari (faktura sarlavhasidan): hisob raqami, MFO, QQS kodi */
  buyerAccount: string
  buyerMfo: string
  buyerVatCode: string
  contractNumber: string
  contractDate: string
  quantity: number
  totalSum: number
  items: ParsedItem[]
}

const toIso = (d: string) => d.split('.').reverse().join('-')

/** Qiymatlar qatori: "тонна 9.230000 679074.45 6267857.14 12% 752142.86 7020000.00" */
export function parseRowValues(rowText: string) {
  // QQS "12%" yoki "12.0%" ko'rinishida bo'ladi
  const vatMatch = rowText.match(/(\d{1,2}(?:\.\d+)?)%/)
  if (!vatMatch) return null
  const vatRate = parseFloat(vatMatch[1])
  const [left, right] = [rowText.slice(0, vatMatch.index), rowText.slice((vatMatch.index ?? 0) + vatMatch[0].length)]
  const unitMatch = left.match(/^[a-zA-Zа-яА-ЯёЁўЎқҚғҒҳҲ³²¹\s`'·/]+/)
  const unitName = unitMatch ? unitMatch[0].trim() : 'tonna'
  const rest = left.substring(unitMatch ? unitMatch[0].length : 0).trimStart()
  const qtyMatch = rest.match(/^(\d+\.\d{6})/)
  if (!qtyMatch) return null
  const quantity = parseFloat(qtyMatch[1])
  const leftNums = rest.substring(qtyMatch[1].length).replace(/\s/g, '').match(/\d+\.\d{2}/g)
  if (!leftNums || leftNums.length < 2) return null
  const rightNums = right.replace(/\s/g, '').match(/\d+\.\d{2}/g)
  if (!rightNums || rightNums.length < 2) return null
  return {
    unitName, quantity, price: parseFloat(leftNums[0]), sum: parseFloat(leftNums[1]),
    vatRate, vatSum: parseFloat(rightNums[0]), totalSum: parseFloat(rightNums[1]),
  }
}

const UNIT_HINTS = ['тонна', 'tonna', 'тн', 'tn', 'кг', 'kg', 'шт', 'dona', 'м³', 'м3', 'литр', 'litr', 'метр', 'metr', 'дона', 'сони']

/**
 * Haqiqiy tovar nomi — jadvalda tartib raqami ("1") bilan MXIK qatori orasidagi qatorlar:
 *   1 / Композиционный / портландцемент ЦЕМ / II/B-K 42,5H в мешках / 02523002001236011 - Портландцемент ...
 * Topilmasa '' (eski/boshqa ko'rinishdagi PDF — chaqiruvchi katalog nomini ishlatadi).
 */
export function findRealName(lines: string[], mxIdx: number, minIdx: number): string {
  const parts: string[] = []
  for (let k = mxIdx - 1; k >= Math.max(minIdx, mxIdx - 8); k--) {
    const t = lines[k].trim()
    if (!t) continue
    if (/^\d{1,3}$/.test(t)) return parts.reverse().join(' ').replace(/\s+/g, ' ').trim()
    const lead = t.match(/^(\d{1,3})\s+(\D.*)$/) // "1 Композиционный ..." — raqam va nom bir qatorda
    if (lead && !/^\d+(\s+\d+)+$/.test(t)) { parts.push(lead[2]); return parts.reverse().join(' ').replace(/\s+/g, ' ').trim() }
    if (/^\d+(\s+\d+){3,}$/.test(t) || /^\d{4,}$/.test(t) || t.includes('%') || t.includes(':') || /\d{17}/.test(t)) return '' // ustun raqamlari / oldingi tovar — tartib raqami topilmadi
    parts.push(t)
  }
  return ''
}

export function parseInvoiceText(raw: string): ParsedInvoice {
  const text = raw.replace(/ /g, ' ')
  let invoiceDate = ''
  let invoiceNumber = ''
  const head = text.match(/(\d{2}\.\d{2}\.\d{4})\s*даги\s*(\d+)-сонли\s*\n\s*Ҳисобварақ-фактура/i)
    || text.match(/(\d{2}\.\d{2}\.\d{4})\s*даги\s*(\d+)-сонли/i)
  if (head) { invoiceDate = toIso(head[1]); invoiceNumber = head[2] }

  // Jismoniy shaxs xaridorda STIR o'rniga 14 xonali JShShIR bo'ladi
  const buyerTin = text.match(/Сотиб олувчининг (?:СТИР|ЖШШИР)[\s\S]*?(\d{14}|\d{9})/i)?.[1] ?? ''
  const sellerTin = text.match(/Етказиб берувчининг (?:СТИР|ЖШШИР)[^\d]{0,60}(\d{14}|\d{9})(?!\d)/i)?.[1] ?? ''
  const buyerName = findBuyerName(text.split('\n'))
  const contract = text.match(/(\d{2}\.\d{2}\.\d{4})\s*даги\s*(\S+)-сонли\s*шартномага/i)

  const lines = text.split('\n')
  const buyerAddress = findBuyerAddress(lines)
  const req = findBuyerRequisites(lines)
  const items: ParsedItem[] = []
  let totalQuantity = 0
  let totalSum = 0
  let lastEnd = 0 // oldingi tovar qatori tugagan joy — haqiqiy nom shundan keyin qidiriladi
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    const mx = line.match(/(\d{17})/)
    if (!mx) continue
    const ownName = line.slice(0, mx.index).replace(/^\d{1,3}(\s+|$)/, '').trim() // "1 Nomi 0252..." — tartib raqamisiz
    const realName = ownName || findRealName(lines, i, lastEnd)
    let productName = line.slice((mx.index || 0) + mx[1].length).replace(/^\s*-\s*/, '').trim()
    let valueRow: string | null = null
    let j = i + 1
    for (; j < Math.min(i + 10, lines.length); j++) {
      const next = lines[j].trim()
      const low = next.toLowerCase()
      if (next.includes('%') && UNIT_HINTS.some(u => low.includes(u))) {
        // Ba'zi PDF'larda nomning davomi va qiymatlar bitta qatorda: "CEMENT ... ГОСТ тонна 7.500000 ..."
        const q = next.match(/(\S+)\s+\d+\.\d{6}/)
        if (q && q.index && q.index > 0) { productName += ' ' + next.slice(0, q.index); valueRow = next.slice(q.index) } else valueRow = next
        break
      }
      if (!/\b\d{17}\b/.test(next) && !next.includes('Жами') && !next.includes('Рахбар')) productName += ' ' + next
    }
    if (!valueRow) continue
    const v = parseRowValues(valueRow)
    if (!v) continue
    const catalogName = productName.replace(/\s+/g, ' ').trim()
    const name = realName || catalogName
    const pk = detectPackaging(name)
    items.push({
      productName: name, catalogName, productMxik: mx[1], packaging: pk !== 'unknown' ? pk : detectPackaging(catalogName), unitName: v.unitName,
      quantity: v.quantity, price: v.price, vatRate: v.vatRate, vatSum: v.vatSum, totalSum: v.totalSum,
    })
    totalQuantity += v.quantity
    totalSum += v.totalSum
    i = j
    lastEnd = j + 1
  }

  return {
    roamingId: (text.match(/Rouming\.uz\)\s*:\s*([0-9a-f]{24})/i)?.[1] ?? '').toLowerCase(),
    didoxId: (text.match(/Didox\.uz\)\s*:\s*([0-9a-f]{32})/i)?.[1] ?? '').toLowerCase(),
    invoiceNumber,
    invoiceDate,
    sellerTin,
    buyerTin,
    buyerName,
    buyerAddress,
    buyerAccount: req.account,
    buyerMfo: req.mfo,
    buyerVatCode: req.vatCode,
    contractNumber: contract?.[2] ?? '',
    contractDate: contract ? toIso(contract[1]) : '',
    quantity: Math.round(totalQuantity * 1000) / 1000,
    totalSum: Math.round(totalSum * 100) / 100,
    items,
  }
}

/** "Сотиб олувчи: ..." dan keyingi "Манзил: ..." (davomi keyingi qatorda bo'lishi mumkin) */
function findBuyerAddress(lines: string[]): string {
  const at = lines.findIndex(l => /Сотиб олувчи\s*:/i.test(l))
  if (at < 0) return ''
  for (let i = at + 1; i < Math.min(at + 5, lines.length); i++) {
    const m = lines[i].match(/^\s*Манзил\s*:\s*(.*)$/i)
    if (!m) continue
    let addr = m[1].trim()
    const next = (lines[i + 1] || '').trim()
    if (next && !next.includes(':') && !/Сотиб|Етказиб|СТИР|ЖШШИР|рақам|Банк|МФО|ҚҚС/i.test(next)) addr += ' ' + next
    return addr.replace(/\s+/g, ' ').replace(/[,\s]+$/, '').slice(0, 300)
  }
  return ''
}

/** Xaridor blokidagi (Сотиб олувчи → mahsulot jadvali) "Х/Р:", "МФО:", QQS kodi — qiymat keyingi qatorda ham bo'lishi mumkin */
function findBuyerRequisites(lines: string[]): { account: string; mfo: string; vatCode: string } {
  const out = { account: '', mfo: '', vatCode: '' }
  const at = lines.findIndex(l => /Сотиб олувчи\s*:/i.test(l))
  if (at < 0) return out
  const end = Math.min(lines.length, at + 20)
  for (let i = at + 1; i < end; i++) {
    const line = lines[i].trim()
    if (/^№|Маҳсулот номи|Етказиб берувчи\s*:/i.test(line)) break
    const after = (re: RegExp) => { const m = line.match(re); if (!m) return ''; return (m[1].trim() || (lines[i + 1] || '').trim()) }
    if (!out.account) { const v = after(/^Х\/Р\s*:\s*(.*)$/i).match(/\d{20}/)?.[0]; if (v) out.account = v }
    if (!out.mfo) { const v = after(/^МФО\s*:\s*(.*)$/i).match(/^\d{5}\b/)?.[0]; if (v) out.mfo = v }
    if (!out.vatCode && /^коди\s*:/i.test(line)) { const v = after(/^коди\s*:\s*(.*)$/i).match(/^\d{12}\b/)?.[0]; if (v) out.vatCode = v }
  }
  return out
}

/** "Сотиб олувчи: "NOM"" + keyingi qatordagi huquqiy shakl ("MCHJ") — nom to'liq, qo'shtirnoq bilan */
function findBuyerName(lines: string[]): string {
  const at = lines.findIndex(l => /Сотиб олувчи\s*:/i.test(l))
  if (at < 0) return ''
  let name = lines[at].replace(/^.*?Сотиб олувчи\s*:\s*/i, '').trim()
  const next = (lines[at + 1] || '').trim()
  if (next && next.length <= 60 && !next.includes(':') && !/Сотиб|Манзил|СТИР|ЖШШИР|рақам/i.test(next)) name += ' ' + next
  return name.replace(/\s+/g, ' ').trim().slice(0, 250)
}
