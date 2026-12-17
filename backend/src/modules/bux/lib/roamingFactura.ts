// Buxgalteriya / ETTN — Roaming (soliq) hisob-faktura JSON'idan faktura (pure).
// Manba: ELEX (docs.1uz.uz) GetDocument javobidagi rasmiy faktura JSON — PDF matnidan ancha aniq:
// xaridor viloyati/tumani nomi bilan keladi, ular SOATO kodiga (ELEX TTN shabloni) moslanadi.

import soato from './soato.json'
import { stem, normalizeUz } from './addressGuess'
import { detectPackaging } from './cargoType'

type Soato = { name: string; code: string; districts?: { name: string; code: string }[] }[]
const SOATO = soato as Soato

export interface RoamingItem {
  productName: string; productMxik: string; packaging: 'bag' | 'bulk' | null; unitName: string
  /** Soliq tasnifi o'lchov birligi kodi (Didox TTN "Ед. изм") */
  unitCode: string | null
  quantity: number; price: number; vatRate: number; vatSum: number; totalSum: number
}
export interface RoamingInvoice {
  roamingId: string; invoiceNumber: string; invoiceDate: string; sellerTin: string
  buyerTin: string; buyerName: string; buyerAddress: string; buyerOblastCode: string | null; buyerRayonCode: string | null
  /** Xaridor rekvizitlari (ELEX/Roaming buyer bloki) */
  buyerDetails: { director: string; accountant: string; phone: string; account: string; mfo: string; vatCode: string }
  contractNumber: string; contractDate: string; quantity: number; totalSum: number; items: RoamingItem[]
}

const n = (v: unknown) => { const x = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) ? x : 0 }
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
const day = (v: unknown) => { const s = str(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : /^\d{2}\.\d{2}\.\d{4}/.test(s) ? s.slice(0, 10).split('.').reverse().join('-') : '' }

/** Roaming viloyat/tuman nomlari → SOATO kodlari (ELEX TTN shabloni). Topilmasa null. */
export function mapRegion(regionName: unknown, districtName: unknown, districtCode?: unknown): { oblastCode: string | null; rayonCode: string | null } {
  const rs = stem(str(regionName))
  const region = rs ? SOATO.find(r => stem(r.name) === rs) : undefined
  if (!region) return { oblastCode: null, rayonCode: null }
  const ds = stem(str(districtName))
  const isCity = /\b(shahri|shahar|sh)\b/.test(normalizeUz(str(districtName)))
  const cands = (region.districts || []).filter(d => ds && stem(d.name) === ds)
  const d = cands.find(c => /shahri/i.test(c.name) === isCity) || cands[0]
    || (districtCode !== undefined && districtCode !== null ? (region.districts || []).find(x => x.code === str(districtCode)) : undefined)
  return { oblastCode: region.code, rayonCode: d ? d.code : null }
}

/** Faktura JSON'i (ELEX/Roaming, camelCase yoki PascalCase) → bizning faktura; faktura emas bo'lsa null */
export function parseRoamingFactura(raw: any): RoamingInvoice | null {
  if (!raw || typeof raw !== 'object') return null
  // Kalitlar katta harfda kelishi ham mumkin (FacturaDoc) — hammasini kichik harfli ko'rinishda olamiz
  // Didox hujjatlar arxivida esa hammasi kichik harf (facturadoc)
  const g = (o: any, k: string) => (o ? (o[k] ?? o[k[0].toUpperCase() + k.slice(1)] ?? o[k.toLowerCase()]) : undefined)
  const doc = g(raw, 'facturaDoc')
  const invoiceNumber = str(g(doc, 'facturaNo'))
  if (!invoiceNumber) return null
  const buyer = g(raw, 'buyer') || {}
  const contract = g(raw, 'contractDoc') || {}
  const products: any[] = g(g(raw, 'productList'), 'products') || []
  const items: RoamingItem[] = products.map(p => {
    const name = str(g(p, 'name')) || str(g(p, 'catalogName'))
    const quantity = n(g(p, 'count'))
    const totalSum = n(g(p, 'deliverySumWithVat')) || n(g(p, 'deliverySum'))
    const pk = detectPackaging(name)
    return {
      productName: name, productMxik: str(g(p, 'catalogCode')).replace(/\D/g, ''),
      packaging: pk === 'unknown' ? null : pk, unitName: str(g(p, 'packageName')) || 'tonna',
      unitCode: str(g(p, 'packageCode')).replace(/\D/g, '') || null,
      quantity, price: n(g(p, 'summa')), vatRate: n(g(p, 'vatRate')), vatSum: n(g(p, 'vatSum')), totalSum,
    }
  }).filter(it => it.quantity > 0)
  const region = mapRegion(g(g(buyer, 'region'), 'name'), g(g(buyer, 'district'), 'name'), g(g(buyer, 'district'), 'districtCode'))
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  return {
    roamingId: str(g(raw, 'facturaId')).toLowerCase(),
    invoiceNumber,
    invoiceDate: day(g(doc, 'facturaDate')),
    sellerTin: str(g(raw, 'sellerTin')).replace(/\D/g, ''),
    buyerTin: (str(g(raw, 'buyerTin')) || str(g(buyer, 'pinfl'))).replace(/\D/g, ''),
    buyerName: str(g(buyer, 'name')),
    buyerAddress: str(g(buyer, 'address')),
    buyerOblastCode: region.oblastCode,
    buyerRayonCode: region.rayonCode,
    buyerDetails: {
      director: str(g(buyer, 'director')), accountant: str(g(buyer, 'accountant')),
      phone: str(g(buyer, 'mobile')) || str(g(buyer, 'workPhone')),
      account: str(g(buyer, 'account')).replace(/\D/g, ''), mfo: str(g(buyer, 'bankId')).replace(/\D/g, ''),
      vatCode: str(g(buyer, 'vatRegCode')).replace(/\D/g, ''),
    },
    contractNumber: str(g(contract, 'contractNo')),
    contractDate: day(g(contract, 'contractDate')),
    quantity: r3(items.reduce((s, it) => s + it.quantity, 0)),
    totalSum: Math.round(items.reduce((s, it) => s + it.totalSum, 0) * 100) / 100,
    items,
  }
}
