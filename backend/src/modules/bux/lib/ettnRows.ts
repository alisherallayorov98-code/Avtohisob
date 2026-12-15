// Buxgalteriya / ETTN — ELEX/Didox import shablonining "ТТН" varag'i qatorlari (pure).
// AvtoETTN excel-generator.js porti: 1-qator sarlavha, 2-qator izoh, 3-qatordan ma'lumot.
// Bir reys = bitta TTN hujjati; ko'p tovarli hujjatda sarlavha maydonlari faqat birinchi qatorda.
// Shablon sarlavhalari elexTemplate.json'da (asl ELEX-import-template.oz.xlsx'dan ko'chirilgan).

import template from './elexTemplate.json'
import { resolveStreetHouse, formatStreetHouse } from './streetHouse'
import soato from './soato.json'
import { effectivePackaging, Packaging } from './cargoType'

export interface EttnItem { productName?: string | null; productMxik?: string | null; unitName?: string | null; quantity: number; price?: number | null; packaging?: string | null }
export interface EttnInvoice {
  id: string
  invoiceNumber: string
  invoiceDate: string
  contractNumber?: string | null
  contractDate?: string | null
  buyerTin: string
  quantity: number
  packaging?: string | null
  items: EttnItem[]
}
export interface EttnVehicle { plateNumber: string; trailerPlate?: string | null; driverPinfl?: string | null; ownerType?: string | null }
export interface UnloadingAddress { oblastCode?: string | null; rayonCode?: string | null; addressText?: string | null; street?: string | null; house?: string | null }
export interface EttnAllocation { invoice: EttnInvoice; vehicle: EttnVehicle; quantity: number; packaging: Packaging; address: UnloadingAddress; /** TTY sanasi 'YYYY-MM-DD' (yo'q bo'lsa faktura sanasi) */ ttnDate?: string | null }
export interface EttnSettings { loadingOblast?: string | null; loadingRayon?: string | null; loadingAddress?: string | null; deliveryCostPerKm?: number | null }

export const ELEX_SHEET = template.sheet as string
export const DEFAULT_MXIK = '02523002001236004'

// Viloyatlar orasidagi taxminiy yo'l masofasi (km), SOATO kodlari bo'yicha
const D: Record<string, Record<string, number>> = {
  '1726': { '1726': 15, '1727': 40, '1718': 330, '1730': 430, '1703': 400, '1706': 590, '1708': 200, '1710': 500, '1712': 460, '1714': 310, '1724': 100, '1722': 680, '1733': 1100, '1735': 1400 },
  '1727': { '1727': 50, '1718': 350, '1730': 450, '1703': 420, '1706': 610, '1708': 210, '1710': 520, '1712': 480, '1714': 330, '1724': 110, '1722': 700, '1733': 1120, '1735': 1420 },
  '1718': { '1718': 75, '1730': 380, '1703': 440, '1706': 260, '1708': 130, '1710': 180, '1712': 180, '1714': 430, '1724': 230, '1722': 460, '1733': 780, '1735': 1030 },
  '1730': { '1730': 30, '1703': 90, '1706': 640, '1708': 530, '1710': 580, '1712': 560, '1714': 130, '1724': 530, '1722': 660, '1733': 1200, '1735': 1500 },
  '1703': { '1703': 20, '1706': 700, '1708': 590, '1710': 640, '1712': 620, '1714': 150, '1724': 500, '1722': 720, '1733': 1260, '1735': 1560 },
  '1706': { '1706': 40, '1708': 390, '1710': 280, '1712': 120, '1714': 700, '1724': 490, '1722': 520, '1733': 490, '1735': 730 },
  '1708': { '1708': 30, '1710': 310, '1712': 310, '1714': 530, '1724': 130, '1722': 590, '1733': 880, '1735': 1130 },
  '1710': { '1710': 50, '1712': 280, '1714': 630, '1724': 400, '1722': 210, '1733': 760, '1735': 1010 },
  '1712': { '1712': 40, '1714': 660, '1724': 360, '1722': 490, '1733': 600, '1735': 850 },
  '1714': { '1714': 20, '1724': 410, '1722': 730, '1733': 1270, '1735': 1570 },
  '1724': { '1724': 40, '1722': 580, '1733': 980, '1735': 1280 },
  '1722': { '1722': 50, '1733': 1010, '1735': 1260 },
  '1733': { '1733': 30, '1735': 200 },
  '1735': { '1735': 80 },
}

/** Masofa simmetrik: jadvalda bir yo'nalish saqlangan */
export function oblastDistance(from?: string | null, to?: string | null): number {
  const a = String(from || '1726'), b = String(to || '1726')
  const v = D[a]?.[b] ?? D[b]?.[a]
  if (v !== undefined) return v
  return a === b ? 50 : 200
}

type Soato = { name: string; code: string; districts?: { name: string; code: string }[] }[]
const SOATO = soato as Soato
export const regionName = (code?: string | null) => SOATO.find(r => r.code === String(code))?.name ?? (code ? String(code) : '')
export function districtName(oblast?: string | null, rayon?: string | null): string {
  const d = SOATO.find(r => r.code === String(oblast))?.districts?.find(x => x.code === String(rayon))
  return d ? d.name : (rayon ? String(rayon) : '')
}

/** 01A123BC → "01 A 123 BC", 30156UBA → "30 156 UBA" (ELEX formati) */
export function normalizePlate(raw: unknown): string {
  const p = String(raw || '').replace(/\s+/g, '').toUpperCase()
  let m = p.match(/^(\d{2})([A-Z])(\d{3})([A-Z]{2})$/)
  if (m) return `${m[1]} ${m[2]} ${m[3]} ${m[4]}`
  m = p.match(/^(\d{2})(\d{3})([A-Z]{3})$/)
  if (m) return `${m[1]} ${m[2]} ${m[3]}`
  return String(raw || '').trim()
}

/** 'DD.MM.YYYY' yoki ISO → 'YYYY-MM-DD' */
export function isoDate(s?: string | null): string {
  if (!s) return ''
  const t = String(s).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10)
  const m = t.match(/^(\d{2})\.(\d{2})\.(\d{4})$/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : t
}

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

/** Excel yaratishdan oldin majburiy maydonlar (takrorsiz xatolar ro'yxati) */
export function validateAllocations(list: EttnAllocation[]): string[] {
  const errors: string[] = []
  for (const a of list) {
    const tag = `Faktura № ${a.invoice.invoiceNumber || '?'}`
    if (![9, 14].includes(digits(a.invoice.buyerTin).length)) errors.push(`${tag}: xaridor STIR/JShShIR noto'g'ri (9 yoki 14 raqam)`)
    if (digits(a.vehicle.driverPinfl).length !== 14) errors.push(`${tag}: haydovchi JShShIR 14 raqam bo'lishi kerak (${a.vehicle.plateNumber || 'mashina?'})`)
    if (!String(a.vehicle.plateNumber || '').trim()) errors.push(`${tag}: mashina davlat raqami yo'q`)
    if (!a.invoice.contractNumber || !a.invoice.contractDate) errors.push(`${tag}: shartnoma raqami yoki sanasi yo'q`)
    if (!(Number(a.quantity) > 0)) errors.push(`${tag}: yuk miqdori noldan katta bo'lishi kerak`)
    for (const it of a.invoice.items || []) {
      if (digits(it.productMxik || DEFAULT_MXIK).length !== 17) errors.push(`${tag}: "${it.productName}" IKPU 17 raqam bo'lishi kerak`)
    }
  }
  return [...new Set(errors)]
}

// Ustunlar shablon sarlavhasi bo'yicha topiladi (tartib o'zgarsa ham ishlaydi)
const FIELD_HEADERS: Record<string, string> = {
  seq: 'т/р №', number: 'ттн рақами', date: 'ттн санаси', type: 'ташув тури',
  contractNo: 'шартнома №', contractDate: 'шартнома санаси', receiver: 'юк қабул қилувчи',
  driver: 'ҳайдовчи жшшири', plate: 'машина давлат', trailer: 'тиркама', responsible: 'масъул шахс',
  loadRegion: 'юклаш вилояти', loadDistrict: 'юклаш тумани', loadAddr: 'юклаш манзили',
  unloadRegion: 'тушириш вилояти', unloadDistrict: 'тушириш тумани', unloadAddr: 'тушириш манзили',
  distance: 'масофа', pricePerKm: '1 км нархи', product: 'товар номи', ikpu: 'икпу',
  pack: 'код упаковки', qty: 'миқдор', price: 'нарх', gross: 'брутто', net: 'нетто',
}

export function columnMap(header: string[]): Record<string, number> {
  const norm = (h: string) => String(h || '').toLowerCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim()
  const heads = header.map(norm)
  const map: Record<string, number> = {}
  for (const [k, text] of Object.entries(FIELD_HEADERS)) {
    const i = heads.findIndex(h => h.startsWith(text))
    if (i >= 0) map[k] = i
  }
  return map
}

/** Matn sifatida saqlanadigan raqamli maydonlar (STIR/JShShIR — Excel 3.05E+08 qilmasin) */
export const TEXT_FIELDS = ['receiver', 'driver'] as const

export interface EttnRowsResult { header: string[]; notes: string[]; rows: (string | number)[][]; textCols: number[]; ttnNumbers: string[] }

/**
 * Taqsimotdan ELEX qatorlari. Har faktura reyslari ketma-ket raqamlanadi: "<faktura>-1", "-2"...
 * Reys qopli/sochma bo'lsa — TTNga faqat shu turdagi tovarlar, miqdor tovarlarga ulush bo'yicha.
 */
export function buildEttnRows(list: EttnAllocation[], settings: EttnSettings): EttnRowsResult {
  const header = template.header as string[]
  const notes = template.notes as string[]
  const col = columnMap(header)
  const COLS = header.length
  const perInvoice: Record<string, number> = {}
  const rows: (string | number)[][] = []
  const ttnNumbers: string[] = []
  const loadOblast = String(settings.loadingOblast || '1726')
  const costPerKm = Number(settings.deliveryCostPerKm) || 1
  const isTon = (it: EttnItem) => ['tonna', 'т', 'тонна', 't', 'тн', 'tn'].includes(String(it.unitName || 'tonna').trim().toLowerCase())

  list.forEach((a, i) => {
    const inv = a.invoice
    perInvoice[inv.id] = (perInvoice[inv.id] || 0) + 1
    const ttnNumber = `${inv.invoiceNumber}-${perInvoice[inv.id]}`
    ttnNumbers.push(ttnNumber)
    const all = inv.items.length ? inv.items : [{ productName: 'Sement', productMxik: DEFAULT_MXIK, unitName: 'tonna', quantity: inv.quantity, price: 0 }]
    const wanted = a.packaging
    const filtered = wanted === 'bag' || wanted === 'bulk' ? all.filter(it => effectivePackaging(inv, it) === wanted) : all
    const items = filtered.length ? filtered : all
    const groupQty = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
    const unloadOblast = String(a.address.oblastCode || '1726')
    const thirdParty = (a.vehicle.ownerType || 'own') === 'third_party'

    items.forEach((it, k) => {
      const ratio = groupQty > 0 ? (Number(it.quantity) || 0) / groupQty : 1 / items.length
      const qty = Math.round(a.quantity * ratio * 1000) / 1000
      const kg = isTon(it) ? Math.round(qty * 1000 * 100) / 100 : qty
      const row: (string | number)[] = new Array(COLS).fill('')
      const set = (key: string, v: string | number) => { if (col[key] !== undefined) row[col[key]] = v }
      if (k === 0) {
        set('seq', i + 1)
        set('number', ttnNumber)
        set('date', a.ttnDate || isoDate(inv.invoiceDate))
        set('type', 2) // sotuvchidan xaridorga
        set('contractNo', inv.contractNumber || '')
        set('contractDate', isoDate(inv.contractDate))
        set('receiver', digits(inv.buyerTin))
        set('driver', digits(a.vehicle.driverPinfl))
        set('plate', normalizePlate(a.vehicle.plateNumber))
        set('trailer', normalizePlate(a.vehicle.trailerPlate))
        set('loadRegion', regionName(loadOblast))
        set('loadDistrict', districtName(loadOblast, settings.loadingRayon))
        // "Кўча, уй" — ELEX vergul bo'yicha ikkiga bo'ladi (elektron TTY: ko'cha va uy alohida majburiy maydon)
        set('loadAddr', formatStreetHouse(resolveStreetHouse({ addressText: settings.loadingAddress })))
        set('unloadRegion', regionName(unloadOblast))
        set('unloadDistrict', districtName(unloadOblast, a.address.rayonCode))
        set('unloadAddr', formatStreetHouse(resolveStreetHouse(a.address)))
        set('distance', oblastDistance(loadOblast, unloadOblast))
        set('pricePerKm', thirdParty ? costPerKm : 0)
      }
      set('product', it.productName || 'Sement')
      set('ikpu', digits(it.productMxik) || DEFAULT_MXIK)
      set('qty', qty)
      set('price', Number(it.price) || 0)
      set('gross', kg)
      set('net', kg)
      rows.push(row)
    })
  })
  return { header, notes, rows, textCols: TEXT_FIELDS.map(f => col[f]).filter(c => c !== undefined), ttnNumbers }
}
