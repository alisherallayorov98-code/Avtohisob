// Buxgalteriya / ETTN — reys (TTN) umumiy turlari va yordamchilari (pure): masofa, davlat raqami, sana, majburiy maydonlar.
// Excel fayl Didox formatida — lib/didoxRows.ts (ELEX import shabloni 2026-12-15 dan ishlatilmaydi).

import soato from './soato.json'
import { Packaging } from './cargoType'

export interface EttnItem { productName?: string | null; productMxik?: string | null; unitName?: string | null; quantity: number; /** Tonnada o'lchanmaydigan tovar: fakturadagi asl miqdor (m³); quantity — tonna */ unitQty?: number | null; price?: number | null; packaging?: string | null; /** Soliq tasnifi o'lchov birligi kodi (ELEX fakturasidan) */ unitCode?: string | null }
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
  /** Didox'da band TTY raqamlari (qo'lda yaratilgan) — yangi raqam ular bilan to'qnashmaydi */
  usedTtyNumbers?: string[] | null
}
export interface EttnVehicle {
  plateNumber: string; trailerPlate?: string | null; driverPinfl?: string | null; ownerType?: string | null
  vehicleModel?: string | null; trailerModel?: string | null; carrierTin?: string | null; customerTin?: string | null
}
export interface UnloadingAddress { oblastCode?: string | null; rayonCode?: string | null; addressText?: string | null; street?: string | null; house?: string | null }
export interface EttnAllocation { invoice: EttnInvoice; vehicle: EttnVehicle; quantity: number; packaging: Packaging; address: UnloadingAddress; /** TTY sanasi 'YYYY-MM-DD' (yo'q bo'lsa faktura sanasi) */ ttnDate?: string | null; /** qayta yuborishda — asl TTY raqami (o'zgarmaydi) */ ttnNumber?: string | null; /** Reysga biriktirilgan tovarlar (lib/tripItems) — bo'lmasa faktura nisbati bo'yicha */ itemQty?: { i: number; mxik: string; qty: number }[] | null }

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

/** 01A123BC → "01 A 123 BC", 30156UBA → "30 156 UBA", tirkama 308088AA → "30 8088 AA" */
export function normalizePlate(raw: unknown): string {
  const p = String(raw || '').replace(/\s+/g, '').toUpperCase()
  let m = p.match(/^(\d{2})([A-Z])(\d{3})([A-Z]{2})$/)
  if (m) return `${m[1]} ${m[2]} ${m[3]} ${m[4]}`
  m = p.match(/^(\d{2})(\d{3})([A-Z]{3})$/)
  if (m) return `${m[1]} ${m[2]} ${m[3]}`
  m = p.match(/^(\d{2})(\d{4})([A-Z]{2})$/)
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
