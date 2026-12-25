// Buxgalteriya / ETTN — Didox TTN import Excel'i ("Лист1", 62 ustun) qatorlari (pure).
//
// Shablon: didoxTemplate.json (asl Didox import faylidan — 3 qatorli sarlavha + birlashtirilgan kataklar,
// ma'lumot 5-qatordan). Bir reys = bitta TTN; ko'p tovarli TTN'da har tovar alohida qator, lekin
// TTN va yuk maydonlari (A..AW, BH..BJ) FAQAT birinchi qatorda, keyingilarida faqat tovar (AX..BG): "п.п ТТН" yoki
// TTN maydoni takrorlansa Didox har qatorni ALOHIDA TTN qilib bo'ladi (2026-12: 3340-8 — 30 t o'rniga 10 t).
// Didox talablari: viloyat/tuman — Didox ID (didoxRegions.json: SOATO → ID), sana DD.MM.YYYY,
// tashuvchi STIR (o'z mashinasi — korxona, yollangan — mashina egasi, mijoz mashinasi — mijoz),
// mashina modeli, IKPU bo'yicha o'lchov birligi kodi (Soliq tasnifi).

import template from './didoxTemplate.json'
import regions from './didoxRegions.json'
import { resolveStreetHouse, formatStreetHouse } from './streetHouse'
import { effectivePackaging } from './cargoType'
import { EttnAllocation, EttnItem, DEFAULT_MXIK, normalizePlate, oblastDistance, regionName, districtName } from './ettnRows'
import { cleanText, latinPlate, splitQty, weightTons } from './ttyAnomaly'
import { nativeOf, isUnweighable } from './itemWeight'
import { nextTtyNumber, ttyNoKey } from './invoiceTtyMatch'

export const DIDOX_SHEET = template.sheet as string
export const DIDOX_HEADER = template.header as string[][]
export const DIDOX_MERGES = template.merges as string[]
export const DIDOX_DATA_ROW = template.dataStartRow as number
const COLS = DIDOX_HEADER[0].length

/** Soliq tasnifi: IKPU → "tonna" o'lchov birligi kodi (sement mahsulotlari, Didox namunaviy faylidan) */
export const DEFAULT_UNIT_CODES: Record<string, string> = {
  '02523002001236001': '1629440', '02523002001236002': '1629439', '02523002001236003': '1629443',
  '02523002001236004': '1629438', '02523002001236005': '1629441', '02523002001236006': '1653800',
  '02523002001236007': '1653801', '02523002001236008': '1770904', '02523002001236009': '1770906',
  '02523002001236011': '1775719', '02523002008000000': '1508653',
}

export interface DidoxSettings {
  companyTin?: string | null
  loadingOblast?: string | null
  loadingRayon?: string | null
  loadingAddress?: string | null
  loadingResponsiblePinfl?: string | null
  deliveryCostPerKm?: number | null
  unitCodes?: Record<string, string> | null
}

const REGIONS = regions as Record<string, number | null>
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const numOrEmpty = (v: unknown): number | string => { const d = digits(v); return d ? Number(d) : '' }

/** SOATO viloyat kodi → Didox viloyat ID (oxirgi ikki raqam: 1718 → 18) */
export function didoxRegionId(oblast?: string | null): number | null {
  const c = String(oblast || '')
  return /^17\d{2}$/.test(c) ? Number(c.slice(2)) : null
}
/** SOATO tuman → Didox tuman ID (moslik jadvali); topilmasa null */
export function didoxDistrictId(oblast?: string | null, rayon?: string | null): number | null {
  const v = REGIONS[`${oblast}:${rayon}`]
  return typeof v === 'number' ? v : null
}

export function unitCodeFor(it: EttnItem & { unitCode?: string | null }, s: DidoxSettings): string {
  const ikpu = digits(it.productMxik) || DEFAULT_MXIK
  return digits(it.unitCode) || digits(s.unitCodes?.[ikpu]) || DEFAULT_UNIT_CODES[ikpu] || ''
}

/** Tashuvchi (Грузоперевозчик): mijoz mashinasi — mijoz, yollangan — mashina egasi, o'zimizniki — korxona */
export function carrierTinFor(a: EttnAllocation, s: DidoxSettings): string {
  const v = a.vehicle
  if (digits(v.customerTin)) return digits(v.customerTin)
  if ((v.ownerType || 'own') === 'third_party') return digits(v.carrierTin)
  return digits(s.companyTin)
}

const dmy = (iso?: string | null) => {
  const t = String(iso || '').trim()
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : t
}

export function itemsOf(a: EttnAllocation): EttnItem[] {
  const inv = a.invoice
  if (a.itemQty?.length) return a.itemQty.map(x => ({ ...inv.items[x.i], quantity: x.qty }))
  const all = inv.items.length ? inv.items : [{ productName: 'Sement', productMxik: DEFAULT_MXIK, unitName: 'tonna', quantity: inv.quantity, price: 0 }]
  const filtered = a.packaging === 'bag' || a.packaging === 'bulk' ? all.filter(it => effectivePackaging(inv, it) === a.packaging) : all
  return filtered.length ? filtered : all
}

/** Reys tovarlari: tons — og'irlik, amount — Didox'ga yoziladigan miqdor (fakturadagi birlikda: tonna yoki m³) */
export function amountsOf(a: EttnAllocation): { it: EttnItem; tons: number; amount: number }[] {
  const items = itemsOf(a)
  // Yaxlitlash qoldig'i oxirgi tovarga — yig'indi reys miqdoriga aniq teng
  const tons = a.itemQty?.length ? a.itemQty.map(x => x.qty) : splitQty(a.quantity, items.map(it => Number(it.quantity) || 0))
  return items.map((it, k) => ({ it, tons: tons[k], amount: nativeOf(a.itemQty?.length ? a.invoice.items[a.itemQty[k].i] : it, tons[k]) }))
}

/** Didox talab qiladigan maydonlar — Excel yaratishdan oldin (takrorsiz) */
export function validateDidox(list: EttnAllocation[], s: DidoxSettings): string[] {
  const errors: string[] = []
  if (![9, 14].includes(digits(s.companyTin).length)) errors.push("Sozlamalarda korxona STIR'i kiritilmagan (Didox: yuk jo'natuvchi)")
  if (didoxDistrictId(s.loadingOblast, s.loadingRayon) === null) errors.push(`Yuklash tumani Didox ma'lumotnomasida yo'q (${regionName(s.loadingOblast)}, ${districtName(s.loadingOblast, s.loadingRayon)}) — Sozlamalarda boshqa tumanni tanlang`)
  const pinfl = digits(s.loadingResponsiblePinfl)
  if (pinfl && pinfl.length !== 14) errors.push("Sozlamalardagi yuk jo'natuvchi mas'ul shaxs JShShIR'i 14 raqam bo'lishi kerak")
  for (const a of list) {
    const tag = `Faktura № ${a.invoice.invoiceNumber || '?'}`
    const plate = a.vehicle.plateNumber || 'mashina'
    if (didoxDistrictId(a.address.oblastCode, a.address.rayonCode) === null) {
      errors.push(`${tag}: tushirish tumani Didox ma'lumotnomasida yo'q (${regionName(a.address.oblastCode)}, ${districtName(a.address.oblastCode, a.address.rayonCode)})`)
    }
    if (!cleanText(a.vehicle.vehicleModel)) errors.push(`${plate}: mashina modeli kiritilmagan (Mashinalar bo'limi)`)
    if (String(a.vehicle.trailerPlate || '').trim() && !String(a.vehicle.trailerModel || '').trim()) errors.push(`${plate}: tirkama modeli kiritilmagan`)
    // O'z mashinasi (korxona balansida) — tashuvchi korxonaning o'zi, uning STIR xatosi yuqorida bitta
    const v = a.vehicle
    if (!digits(v.customerTin) && (v.ownerType || 'own') === 'third_party' && ![9, 14].includes(digits(v.carrierTin).length)) {
      errors.push(`${plate}: yollangan mashina — egasining (tashuvchi) STIR'ini kiriting yoki mashina korxona balansida bo'lsa, Mashinalar bo'limida "O'zimizniki" deb belgilang`)
    }
    for (const it of itemsOf(a)) {
      if (!unitCodeFor(it, s)) errors.push(`IKPU ${digits(it.productMxik) || DEFAULT_MXIK} ("${it.productName || ''}"): o'lchov birligi kodi yo'q — Sozlamalarda kiriting`)
    }
  }
  return [...new Set(errors)]
}

/**
 * Bloklamaydigan ogohlantirishlar (ko'p tovarli TTY): reys fakturaning bir qismi bo'lsa-yu tovarlar har xil
 * o'lchov birligida — nisbat bo'yicha bo'lish taxminiy; o'lchov birligi tonna/kg emas — brutto/netto miqdorga teng yoziladi.
 */
export function didoxWarnings(list: EttnAllocation[]): string[] {
  const out: string[] = []
  for (const a of list) {
    const items = itemsOf(a)
    if (items.length < 2) continue
    const tag = `Faktura № ${a.invoice.invoiceNumber || '?'} (${a.vehicle.plateNumber || 'mashina'})`
    const units = new Set(items.map(it => cleanText(it.unitName).toLowerCase() || 'tonna'))
    out.push(`${tag}: ${items.length} xil tovar — Didox'ga yuklagach BITTA TTY va ${items.length} qator, jami ${a.quantity} bo'lganini tekshiring`)
    const groupQty = items.reduce((t, it) => t + (Number(it.quantity) || 0), 0)
    if (units.size > 1 && Math.abs(groupQty - a.quantity) > 0.001) out.push(`${tag}: tovarlar har xil o'lchov birligida (${[...units].join(', ')}) va faktura bir necha mashinaga bo'lingan — har tovar miqdorini faylda tekshiring`)
    const odd = items.filter(it => weightTons(it.unitName, 1) === null && !(isUnweighable(it) && Number(it.unitQty) > 0)).map(it => cleanText(it.unitName))
    if (odd.length) out.push(`${tag}: o'lchov birligi "${[...new Set(odd)].join(', ')}" — brutto/netto og'irligi miqdorga teng yoziladi, Didox'da tekshiring`)
  }
  return [...new Set(out)]
}

/** Excel ustun harfi → indeks (A=0) */
export function colIndex(letters: string): number {
  return letters.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
}

const ITEM_FROM = colIndex('AX'), ITEM_TO = colIndex('BG')
/** Reysning fayl tuzilishi versiyasi (bux_trips.fileLayout) */
export const FILE_LAYOUT = 2

export interface DidoxRowsResult { rows: (string | number)[][]; ttnNumbers: string[] }

export function buildDidoxRows(list: EttnAllocation[], s: DidoxSettings): DidoxRowsResult {
  const rows: (string | number)[][] = []
  const ttnNumbers: string[] = []
  // Fakturaning band TTY raqamlari (Didox'da qo'lda yaratilgan) — yangi raqam ular bilan to'qnashmaydi
  const used = new Map<string, Set<string>>()
  const counters: Record<string, { n: number }> = {}
  const loadOblast = String(s.loadingOblast || '1726')
  const load = formatStreetHouse(resolveStreetHouse({ addressText: s.loadingAddress }))
  const costPerKm = Number(s.deliveryCostPerKm) || 1
  const sellerTin = numOrEmpty(s.companyTin)

  list.forEach((a, i) => {
    const inv = a.invoice
    if (!used.has(inv.id)) used.set(inv.id, new Set((inv.usedTtyNumbers || []).map(ttyNoKey)))
    const ttnNumber = a.ttnNumber || nextTtyNumber(String(inv.invoiceNumber), used.get(inv.id)!, counters[inv.id] ||= { n: 0 })
    ttnNumbers.push(ttnNumber)
    const items = amountsOf(a)
    const unloadOblast = String(a.address.oblastCode || '1726')
    const distance = oblastDistance(loadOblast, unloadOblast)
    const perKm = (a.vehicle.ownerType || 'own') === 'third_party' && !digits(a.vehicle.customerTin) ? costPerKm : 1
    const buyer = numOrEmpty(inv.buyerTin)
    const driver = numOrEmpty(a.vehicle.driverPinfl)

    items.forEach(({ it, tons, amount: qty }, k) => {
      const weight = weightTons(it.unitName, tons) ?? tons
      const price = Math.round((Number(it.price) || 0) * 1e5) / 1e5 // Didox: verguldan keyin 5 xonagacha
      const row: (string | number)[] = new Array(COLS).fill('')
      const set = (col: string, v: string | number) => { if (k === 0 || (colIndex(col) >= ITEM_FROM && colIndex(col) <= ITEM_TO)) row[colIndex(col)] = v }
      set('A', i + 1); set('B', 2); set('C', ttnNumber); set('D', dmy(a.ttnDate || inv.invoiceDate))
      set('E', cleanText(inv.contractNumber)); set('F', dmy(inv.contractDate))
      set('G', sellerTin); set('I', buyer); set('K', buyer); set('M', numOrEmpty(carrierTinFor(a, s))); set('S', buyer)
      set('W', 1); set('X', normalizePlate(latinPlate(a.vehicle.plateNumber))); set('Y', cleanText(a.vehicle.vehicleModel))
      if (cleanText(a.vehicle.trailerPlate)) { set('AA', normalizePlate(latinPlate(a.vehicle.trailerPlate))); set('AB', cleanText(a.vehicle.trailerModel)) }
      set('AE', driver); set('AF', driver)
      set('AG', 1)
      set('AH', didoxRegionId(loadOblast) ?? ''); set('AI', didoxDistrictId(loadOblast, s.loadingRayon) ?? ''); set('AJ', cleanText(load))
      if (digits(s.loadingResponsiblePinfl)) set('AM', numOrEmpty(s.loadingResponsiblePinfl))
      set('AN', didoxRegionId(unloadOblast) ?? ''); set('AO', didoxDistrictId(unloadOblast, a.address.rayonCode) ?? '')
      set('AP', cleanText(formatStreetHouse(resolveStreetHouse(a.address))))
      set('AX', k + 1)
      set('AZ', digits(it.productMxik) || DEFAULT_MXIK); set('BA', cleanText(it.productName) || 'Sement')
      set('BB', numOrEmpty(unitCodeFor(it, s))); set('BC', qty); set('BD', price); set('BE', Math.round(qty * price * 100) / 100)
      set('BF', weight); set('BG', weight)
      set('BH', distance); set('BI', perKm); set('BJ', Math.round(distance * perKm * 100) / 100)
      rows.push(row)
    })
  })
  return { rows, ttnNumbers }
}
