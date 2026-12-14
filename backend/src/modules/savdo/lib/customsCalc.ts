// Savdo — import BOJXONA kalkulyatori (pure). Bir-ikki ma'lumotdan (miqdor, valyutadagi narx,
// kurs, og'irlik) bojxonaga to'lanadigan hamma narsani va har birlikning to'liq tannarxini chiqaradi.
//
// Har qator uchun:
//   tovar (so'm)          = miqdor × narx × kurs
//   chegaragacha transport= umumiy summa qatorlarga QIYMAT bo'yicha bo'linadi (valyutada kiritiladi)
//   bojxona qiymati       = tovar + transport ulushi
//   boj                   = bojxona qiymati × boj %
//   aksiz                 = bojxona qiymati × aksiz %
//   import QQS            = (bojxona qiymati + boj + aksiz) × QQS %
//   rasmiylashtirish yig'imi = bojxona qiymati × yig'im %
//   utilizatsiya          = asos (kg = miqdor × birlik og'irligi, yoki dona) × eng kam oylik × foiz / 100
//   boshqa xarajatlar     = (deklarant, sertifikat, ichki transport ...) qiymat bo'yicha bo'linadi
//   to'liq tannarx        = tovar + transport + boj + aksiz + yig'im + utilizatsiya + boshqa (+ QQS, agar vatInCost)
// QQS to'lovchi korxona import QQSni hisobga oladi (qaytariladi) — shuning uchun tannarxga qo'shish TANLOV.
// Taqsimot yig'indisi kiritilgan summaga AYNAN teng (oxirgi qator qoldiqni oladi).

import { LevyBasis } from './levyCalc'

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100

export interface CustomsLineIn {
  productId?: string | null
  name: string
  quantity: number
  /** Valyutadagi birlik narxi */
  price: number
  /** Bir birlik og'irligi, kg (utilizatsiya per_kg uchun) */
  unitWeightKg?: number | null
  /** Boj foizi; null — umumiy (header) foiz olinadi */
  dutyPct?: number | null
  excisePct?: number | null
  levyRateId?: string | null
  levyName?: string | null
  levyBasis?: LevyBasis | null
  /** Eng kam oylikdan foiz */
  levyPercent?: number | null
}

export interface CustomsCalcIn {
  currency: string
  rate: number
  /** Chegaragacha transport (valyutada, butun partiyaga) */
  freight: number
  dutyPct: number
  excisePct: number
  customsFeePct: number
  vatPct: number
  vatInCost: boolean
  minWage: number
  /** Boshqa xarajatlar, so'mda (deklarant, sertifikat, ichki transport ...) */
  otherCosts: { label: string; amount: number }[]
  lines: CustomsLineIn[]
}

export interface CustomsLineOut {
  goods: number
  freight: number
  customsValue: number
  dutyPct: number
  duty: number
  excisePct: number
  excise: number
  vat: number
  customsFee: number
  levyBasisQty: number
  levy: number
  other: number
  weightKg: number
  total: number
  unitCost: number
}

export interface CustomsTotals {
  quantity: number
  weightKg: number
  goodsForeign: number
  goods: number
  freight: number
  customsValue: number
  duty: number
  excise: number
  vat: number
  customsFee: number
  levy: number
  other: number
  /** Bojxonaga to'lanadigan jami: boj + aksiz + QQS + yig'im + utilizatsiya */
  customsPayable: number
  /** Tannarxga kirgan jami (tovar + barcha xarajat, QQS — tanlovga ko'ra) */
  landed: number
  /** Tovar qiymatiga nisbatan qo'shimcha xarajat, % */
  extraPct: number
  /** Qatorlar boj/aksiz foizi har xil (kirim hujjatida umumiy summa qiymat bo'yicha bo'linadi — taxminiy) */
  mixedRates: boolean
}

export interface CustomsCalcOut { lines: CustomsLineOut[]; totals: CustomsTotals }

function pct(v: unknown, name: string): number {
  const n = Number(v ?? 0)
  if (!Number.isFinite(n) || n < 0 || n > 1000) throw new Error(`${name} foizi noto'g'ri`)
  return n
}

/** Summani og'irliklar bo'yicha bo'lish; yig'indi summaga AYNAN teng. */
export function allocate(total: number, weights: number[]): number[] {
  if (weights.length === 0) return []
  const wSum = weights.reduce((a, b) => a + b, 0)
  let used = 0
  return weights.map((w, i) => {
    if (i === weights.length - 1) return r2(total - used)
    const s = wSum > 0 ? r2((total * w) / wSum) : r2(total / weights.length)
    used += s
    return s
  })
}

export function computeCustoms(input: CustomsCalcIn): CustomsCalcOut {
  const isUzs = String(input.currency || '').toUpperCase() === 'UZS'
  const rate = isUzs ? 1 : Number(input.rate)
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("Kursni kiriting (1 valyuta = necha so'm)")
  const freightForeign = Number(input.freight || 0)
  if (!Number.isFinite(freightForeign) || freightForeign < 0) throw new Error("Transport summasi noto'g'ri")
  const dutyDef = pct(input.dutyPct, 'Boj')
  const exciseDef = pct(input.excisePct, 'Aksiz')
  const feePct = pct(input.customsFeePct, "Rasmiylashtirish yig'imi")
  const vatPct = pct(input.vatPct, 'QQS')
  const minWage = Number(input.minWage || 0)

  const lines = input.lines.filter(l => Number(l.quantity) > 0)
  if (lines.length === 0) throw new Error("Kamida bitta qatorga miqdor kiriting")

  const goods = lines.map(l => {
    const q = Number(l.quantity); const p = Number(l.price)
    if (!Number.isFinite(p) || p < 0) throw new Error(`"${l.name}": narx noto'g'ri`)
    return r2(q * p * rate)
  })
  const freight = allocate(r2(freightForeign * rate), goods)
  const otherTotal = r2((input.otherCosts || []).reduce((s, c) => {
    const a = Number(c.amount)
    if (!Number.isFinite(a) || a < 0) throw new Error(`"${c.label}": summa noto'g'ri`)
    return s + a
  }, 0))
  const other = allocate(otherTotal, goods)

  const out: CustomsLineOut[] = lines.map((l, i) => {
    const q = Number(l.quantity)
    const dutyPct = l.dutyPct != null && (l.dutyPct as any) !== '' ? pct(l.dutyPct, 'Boj') : dutyDef
    const excisePct = l.excisePct != null && (l.excisePct as any) !== '' ? pct(l.excisePct, 'Aksiz') : exciseDef
    const customsValue = r2(goods[i] + freight[i])
    const duty = r2((customsValue * dutyPct) / 100)
    const excise = r2((customsValue * excisePct) / 100)
    const vat = r2(((customsValue + duty + excise) * vatPct) / 100)
    const customsFee = r2((customsValue * feePct) / 100)
    const w = Number(l.unitWeightKg || 0)
    const weightKg = Math.round(q * (w > 0 ? w : 0) * 1000) / 1000

    let levyBasisQty = 0
    let levy = 0
    if (l.levyBasis && Number(l.levyPercent) > 0) {
      if (!(minWage > 0)) throw new Error("Utilizatsiya uchun eng kam oylik ish haqini kiriting")
      if (l.levyBasis === 'per_kg') {
        if (!(w > 0)) throw new Error(`"${l.name}": utilizatsiya kg bo'yicha — birlik og'irligini kiriting`)
        levyBasisQty = weightKg
      } else levyBasisQty = q
      levy = r2(levyBasisQty * ((minWage * Number(l.levyPercent)) / 100))
    }

    const total = r2(customsValue + duty + excise + customsFee + levy + other[i] + (input.vatInCost ? vat : 0))
    return {
      goods: goods[i], freight: freight[i], customsValue, dutyPct, duty, excisePct, excise, vat, customsFee,
      levyBasisQty, levy, other: other[i], weightKg, total, unitCost: r2(total / q),
    }
  })

  const sum = (f: (x: CustomsLineOut) => number) => r2(out.reduce((s, x) => s + f(x), 0))
  const g = sum(x => x.goods)
  const landed = sum(x => x.total)
  const duty = sum(x => x.duty); const excise = sum(x => x.excise); const vat = sum(x => x.vat)
  const customsFee = sum(x => x.customsFee); const levy = sum(x => x.levy)
  return {
    lines: out,
    totals: {
      quantity: Math.round(lines.reduce((s, l) => s + Number(l.quantity), 0) * 1000) / 1000,
      weightKg: Math.round(out.reduce((s, x) => s + x.weightKg, 0) * 1000) / 1000,
      goodsForeign: r2(lines.reduce((s, l) => s + Number(l.quantity) * Number(l.price), 0)),
      goods: g, freight: sum(x => x.freight), customsValue: sum(x => x.customsValue),
      duty, excise, vat, customsFee, levy, other: sum(x => x.other),
      customsPayable: r2(duty + excise + vat + customsFee + levy),
      landed,
      extraPct: g > 0 ? r2(((landed - g) / g) * 100) : 0,
      mixedRates: new Set(out.map(x => `${x.dutyPct}|${x.excisePct}`)).size > 1,
    },
  }
}

/**
 * Kalkulyatordan import kirim QORALAMASI (purchaseService.saveDocDraft formati, frontend formasi bilan bir xil).
 * Boj/aksiz/yig'im/QQS — "Bojxona xarajatlari" guruhiga umumiy summa sifatida; transport va boshqalar —
 * "Qo'shimcha"ga; utilizatsiya — qatorning o'z yig'imi (levyRateId + foiz + og'irlik) sifatida.
 */
export function toPurchaseDraft(input: CustomsCalcIn, result: CustomsCalcOut, meta: { warehouseId: string; supplierId?: string | null; invoiceNumber?: string | null; notes?: string | null }) {
  const t = result.totals
  const costs: { label: string; amount: string; mode: 'total'; group: 'customs' | 'other' }[] = []
  const add = (label: string, amount: number, group: 'customs' | 'other') => {
    if (amount > 0) costs.push({ label, amount: String(amount), mode: 'total', group })
  }
  const rateLabel = (k: 'dutyPct' | 'excisePct') => t.mixedRates ? '' : ` (${result.lines[0]?.[k] ?? 0}%)`
  add(`Bojxona boji${rateLabel('dutyPct')}`, t.duty, 'customs')
  add(`Aksiz${rateLabel('excisePct')}`, t.excise, 'customs')
  add(`Bojxona rasmiylashtiruv yig'imi (${input.customsFeePct}%)`, t.customsFee, 'customs')
  if (input.vatInCost) add(`Import QQS (${input.vatPct}%)`, t.vat, 'customs')
  add('Chegaragacha transport', t.freight, 'other')
  for (const c of input.otherCosts || []) add(c.label || 'Boshqa xarajat', r2(Number(c.amount) || 0), 'other')

  const isUzs = String(input.currency).toUpperCase() === 'UZS'
  return {
    warehouseId: meta.warehouseId, supplierId: meta.supplierId || null, invoiceNumber: meta.invoiceNumber || '',
    currency: isUzs ? 'UZS' : String(input.currency).toUpperCase(),
    exchangeRate: isUzs ? 1 : input.rate, rate: isUzs ? '' : String(input.rate),
    allocBy: 'value', isOfficial: true, notes: meta.notes || '',
    minWage: input.minWage > 0 ? String(input.minWage) : null,
    costs,
    lines: input.lines.filter(l => l.productId && Number(l.quantity) > 0).map(l => ({
      productId: l.productId, quantity: String(l.quantity), price: String(l.price),
      unitWeightKg: l.unitWeightKg ? String(l.unitWeightKg) : '',
      levyRateId: l.levyRateId || '', levyPercent: l.levyRateId && l.levyPercent != null ? String(l.levyPercent) : '',
    })),
  }
}
