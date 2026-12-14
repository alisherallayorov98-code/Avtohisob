// Tannarx kalkulyatori — formada jonli ko'rsatish uchun hisob.
// Serverdagi nusxa: backend/src/modules/savdo/lib/costCalc.ts — algoritm bir xil bo'lishi shart
// (taqsimot import kirim bilan bir xil: lib/landed.ts → previewLanded).

import { previewLanded } from './landed'

export const BASE = 'UZS'
const r2 = (n: number): number => Math.round(n * 100) / 100

export type CostMode = 'total' | 'per_unit'
export interface FCurrency { code: string; rate: string }
export interface FLine { name: string; quantity: string; price: string; currency: string }
export interface FCost { label: string; amount: string; currency: string; mode: CostMode }
export interface CalcForm {
  name: string
  notes: string
  currencies: FCurrency[]
  lines: FLine[]
  costs: FCost[]
  allocBy: 'value' | 'quantity'
  showIn: string
}

export const COST_PRESETS = [
  'Transport (Xitoy → chegara)', 'Transport (chegara → ombor)', 'Bojxona to\'lovi', 'QQS (import)',
  'Aksiz', 'Utilizatsiya yig\'imi', 'Sertifikat', 'Deklarant', 'Bank komissiyasi', 'Yuklash / tushirish', 'Boshqa',
]

export const emptyLine = (currency = 'USD'): FLine => ({ name: '', quantity: '', price: '', currency })
export const emptyCost = (currency = BASE): FCost => ({ label: '', amount: '', currency, mode: 'total' })

export function emptyCalc(): CalcForm {
  return {
    name: '', notes: '',
    currencies: [{ code: 'USD', rate: '' }],
    lines: [emptyLine('USD')],
    costs: [],
    allocBy: 'value',
    showIn: 'USD',
  }
}

export const norm = (c: string): string => (c || '').trim().toUpperCase()

export function rateOf(cur: FCurrency[], code: string): number {
  const c = norm(code)
  if (!c || c === BASE) return 1
  const f = cur.find(x => norm(x.code) === c)
  const r = f ? Number(f.rate) : 0
  return r > 0 ? r : 0
}

export interface LiveResult {
  lines: { priceUzs: number; extraCost: number; unitCost: number; lineTotal: number; ok: boolean }[]
  goodsTotal: number
  costsTotal: number
  grandTotal: number
  totalQty: number
  showRate: number
  missingRates: string[]
}

/** Jonli hisob. Kursi yo'q valyutadagi qator/xarajat hisobga kirmaydi va missingRates'da qaytadi. */
export function liveCalc(f: CalcForm): LiveResult {
  const missing = new Set<string>()
  const lineIn = f.lines.map(l => {
    const q = Number(l.quantity) || 0
    const r = rateOf(f.currencies, l.currency)
    if (r <= 0) missing.add(norm(l.currency))
    return { quantity: q, price: r > 0 ? (Number(l.price) || 0) * r : 0, ok: r > 0 && q > 0 }
  })
  let extraTotal = 0
  let perUnit = 0
  for (const c of f.costs) {
    const r = rateOf(f.currencies, c.currency)
    if (r <= 0) { missing.add(norm(c.currency)); continue }
    const v = (Number(c.amount) || 0) * r
    if (c.mode === 'per_unit') perUnit += v
    else extraTotal += v
  }
  const valid = lineIn.filter(l => l.ok)
  const out = previewLanded(valid.map(l => ({ quantity: l.quantity, price: l.price })), 1, r2(extraTotal), f.allocBy, r2(perUnit))
  let k = 0
  const lines = lineIn.map(l => {
    if (!l.ok) return { priceUzs: r2(l.price), extraCost: 0, unitCost: 0, lineTotal: 0, ok: false }
    const o = out[k++]
    return { priceUzs: r2(l.price), extraCost: o.extraCost, unitCost: o.unitCost, lineTotal: o.lineTotal, ok: true }
  })
  const goodsTotal = r2(valid.reduce((s, l) => s + l.quantity * l.price, 0))
  const costsTotal = r2(lines.reduce((s, l) => s + l.extraCost, 0))
  const totalQty = Math.round(valid.reduce((s, l) => s + l.quantity, 0) * 1000) / 1000
  const show = norm(f.showIn)
  return {
    lines, goodsTotal, costsTotal,
    grandTotal: r2(goodsTotal + costsTotal),
    totalQty,
    showRate: show && show !== BASE ? rateOf(f.currencies, show) : 0,
    missingRates: [...missing].filter(Boolean),
  }
}

/** Serverga yuboriladigan tana */
export function toBody(f: CalcForm) {
  return {
    name: f.name.trim(),
    notes: f.notes.trim() || null,
    input: {
      currencies: f.currencies.filter(c => norm(c.code) && norm(c.code) !== BASE).map(c => ({ code: norm(c.code), rate: Number(c.rate) })),
      lines: f.lines.filter(l => l.name.trim() || Number(l.quantity) > 0).map(l => ({
        name: l.name.trim(), quantity: Number(l.quantity), price: Number(l.price) || 0, currency: norm(l.currency) || BASE,
      })),
      costs: f.costs.filter(c => Number(c.amount) > 0).map(c => ({
        label: c.label.trim(), amount: Number(c.amount), currency: norm(c.currency) || BASE, mode: c.mode,
      })),
      allocBy: f.allocBy,
      showIn: norm(f.showIn),
    },
  }
}

/** Saqlangan yozuvni formaga aylantiradi */
export function fromRecord(rec: any): CalcForm {
  const inp = rec?.input || {}
  const s = (v: any) => (v === null || v === undefined ? '' : String(v))
  return {
    name: s(rec?.name),
    notes: s(rec?.notes),
    currencies: (inp.currencies || []).map((c: any) => ({ code: s(c.code), rate: s(c.rate) })),
    lines: (inp.lines || []).map((l: any) => ({ name: s(l.name), quantity: s(l.quantity), price: s(l.price), currency: s(l.currency) || BASE })),
    costs: (inp.costs || []).map((c: any) => ({ label: s(c.label), amount: s(c.amount), currency: s(c.currency) || BASE, mode: c.mode === 'per_unit' ? 'per_unit' : 'total' })),
    allocBy: inp.allocBy === 'quantity' ? 'quantity' : 'value',
    showIn: s(inp.showIn),
  }
}
