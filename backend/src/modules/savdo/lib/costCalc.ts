// Tannarx kalkulyatori — TAXMINIY import tannarxi (pure, DB'siz, testlanadi).
//
// Import kirimdan farqi: omborga hech narsa kirmaydi, mahsulot katalogiga bog'lanmaydi.
// Foydalanuvchi hamma narsani qo'lda yozadi: tovar nomi, miqdor, narx (istalgan valyutada),
// xarajatlar (istalgan valyutada) va valyuta kurslari. Natija — so'mda (va xohlasa
// tanlangan valyutada) birlik va jami tannarx.
//
// Taqsimot algoritmi import kirim bilan BIR XIL: lib/landedCost.ts → computeLandedCost
// (narxlar avval so'mga aylantiriladi, keyin kurs=1 bilan chaqiriladi).
// Frontend nusxasi: frontend/src/modules/savdo/lib/costCalc.ts — bir xil bo'lishi shart.

import { computeLandedCost } from './landedCost'

export const BASE_CURRENCY = 'UZS'

const r2 = (n: number): number => Math.round(n * 100) / 100

export interface CalcCurrency { code: string; rate: number }          // 1 code = rate so'm
export interface CalcLine { name: string; quantity: number; price: number; currency: string }
export interface CalcCost { label: string; amount: number; currency: string; mode: 'total' | 'per_unit' }

export interface CalcInput {
  currencies: CalcCurrency[]
  lines: CalcLine[]
  costs: CalcCost[]
  allocBy: 'value' | 'quantity'
  /** Natijani qo'shimcha ko'rsatish valyutasi (masalan USD). UZS yoki bo'sh — faqat so'm. */
  showIn: string
}

export interface CalcLineOut {
  priceUzs: number       // birlik narxi so'mda (xarajatsiz)
  extraCost: number      // shu qatorga tushgan jami xarajat, so'm
  unitCost: number       // to'liq birlik tannarx, so'm
  lineTotal: number      // miqdor × birlik tannarx, so'm
}

export interface CalcResult {
  lines: CalcLineOut[]
  goodsTotal: number     // tovarlar qiymati, so'm
  costsTotal: number     // barcha xarajatlar, so'm
  grandTotal: number     // umumiy tannarx, so'm
  totalQty: number
  /** showIn valyutasidagi kurs (1 showIn = ? so'm); 0 — ko'rsatilmaydi */
  showRate: number
}

export function normCode(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase()
}

/** Valyuta kursi so'mda. UZS — 1. Topilmasa yoki noto'g'ri bo'lsa — 0. */
export function rateOf(currencies: CalcCurrency[], code: string): number {
  const c = normCode(code)
  if (!c || c === BASE_CURRENCY) return 1
  const found = currencies.find(x => normCode(x.code) === c)
  return found && Number.isFinite(found.rate) && found.rate > 0 ? found.rate : 0
}

export function computeCostCalc(input: CalcInput): CalcResult {
  const { currencies, lines, costs, allocBy } = input

  for (const l of lines) {
    if (rateOf(currencies, l.currency) <= 0) throw new Error(`"${normCode(l.currency)}" valyutasi uchun kurs kiritilmagan`)
  }
  for (const c of costs) {
    if (rateOf(currencies, c.currency) <= 0) throw new Error(`"${normCode(c.currency)}" valyutasi uchun kurs kiritilmagan`)
  }

  const priced = lines.map(l => ({ quantity: l.quantity, price: l.price * rateOf(currencies, l.currency) }))
  const extraTotal = r2(costs.filter(c => c.mode === 'total')
    .reduce((s, c) => s + c.amount * rateOf(currencies, c.currency), 0))
  const perUnit = r2(costs.filter(c => c.mode === 'per_unit')
    .reduce((s, c) => s + c.amount * rateOf(currencies, c.currency), 0))

  const out = lines.length ? computeLandedCost(priced, 1, extraTotal, allocBy, perUnit) : []
  const resLines: CalcLineOut[] = out.map((o, i) => ({
    priceUzs: r2(priced[i].price),
    extraCost: o.extraCost,
    unitCost: o.unitCost,
    lineTotal: o.lineTotal,
  }))

  const goodsTotal = r2(priced.reduce((s, p) => s + p.quantity * p.price, 0))
  const costsTotal = r2(resLines.reduce((s, l) => s + l.extraCost, 0))
  const totalQty = Math.round(lines.reduce((s, l) => s + l.quantity, 0) * 1000) / 1000
  const show = normCode(input.showIn)
  const showRate = show && show !== BASE_CURRENCY ? rateOf(currencies, show) : 0

  return {
    lines: resLines,
    goodsTotal,
    costsTotal,
    grandTotal: r2(goodsTotal + costsTotal),
    totalQty,
    showRate,
  }
}

// ── Validatsiya (controller uchun) ───────────────────────────────────────────
// Bir nol ortiq yozilganini ushlash uchun chegaralar.
const MAX_LINES = 200
const MAX_COSTS = 100
const MAX_CURRENCIES = 10
const MAX_AMOUNT = 1e13
const CODE_RE = /^[A-Z]{3,8}$/

function num(raw: unknown): number {
  if (raw === '' || raw === null || raw === undefined) return NaN
  return Number(raw)
}

/** Kiruvchi JSON'ni tozalaydi. Xato bo'lsa — o'zbekcha xabar bilan Error. */
export function parseCalcInput(body: any): CalcInput {
  const rawCur = Array.isArray(body?.currencies) ? body.currencies : []
  const rawLines = Array.isArray(body?.lines) ? body.lines : []
  const rawCosts = Array.isArray(body?.costs) ? body.costs : []
  if (rawCur.length > MAX_CURRENCIES) throw new Error(`Valyutalar ${MAX_CURRENCIES} tadan oshmasin`)
  if (rawLines.length > MAX_LINES) throw new Error(`Qatorlar ${MAX_LINES} tadan oshmasin`)
  if (rawCosts.length > MAX_COSTS) throw new Error(`Xarajatlar ${MAX_COSTS} tadan oshmasin`)

  const currencies: CalcCurrency[] = []
  for (const c of rawCur) {
    const code = normCode(c?.code)
    if (!code || code === BASE_CURRENCY) continue
    if (!CODE_RE.test(code)) throw new Error(`Valyuta kodi noto'g'ri: "${code}"`)
    if (currencies.some(x => x.code === code)) throw new Error(`"${code}" valyutasi ikki marta kiritilgan`)
    const rate = num(c?.rate)
    if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_AMOUNT) throw new Error(`"${code}" kursi musbat son bo'lishi kerak`)
    currencies.push({ code, rate })
  }

  const lines: CalcLine[] = rawLines.map((l: any, i: number) => {
    const name = String(l?.name ?? '').trim().slice(0, 200)
    const quantity = num(l?.quantity)
    const price = num(l?.price)
    if (!name) throw new Error(`${i + 1}-qator: tovar nomini yozing`)
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_AMOUNT) throw new Error(`${i + 1}-qator: miqdor musbat bo'lishi kerak`)
    if (!Number.isFinite(price) || price < 0 || price > MAX_AMOUNT) throw new Error(`${i + 1}-qator: narx noto'g'ri`)
    return { name, quantity, price, currency: normCode(l?.currency) || BASE_CURRENCY }
  })
  if (lines.length === 0) throw new Error("Kamida bitta tovar qatorini kiriting")

  const costs: CalcCost[] = rawCosts.map((c: any, i: number) => {
    const label = String(c?.label ?? '').trim().slice(0, 120)
    const amount = num(c?.amount)
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) throw new Error(`${i + 1}-xarajat: summa noto'g'ri`)
    return {
      label: label || 'Xarajat',
      amount,
      currency: normCode(c?.currency) || BASE_CURRENCY,
      mode: c?.mode === 'per_unit' ? 'per_unit' : 'total',
    }
  })

  return {
    currencies,
    lines,
    costs,
    allocBy: body?.allocBy === 'quantity' ? 'quantity' : 'value',
    showIn: normCode(body?.showIn),
  }
}
