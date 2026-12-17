// Buxgalteriya / ETTN — "Farq tahlili": Didox'dan o'tmagan TTY'lar o'tganlardan NIMASI bilan farq qiladi (pure).
//
// Tashqi AI YO'Q (ma'lumot O'zbekistonda qoladi) — deterministik statistik solishtirish:
//   • "ishonchli" to'plamlar har safar o'tgan TTY'lardan jonli quriladi (mashina, tashuvchi, haydovchi, mijoz,
//     IKPU, o'lchov birligi, tuman) — Didox tekshiruvi qancha ko'p bo'lsa, tizim shuncha aniq;
//   • foydalanuvchi kiritgan Didox xato matni (`didoxError`) — o'sha mashina/tashuvchi/mijoz keyingi fayllarda
//     ogohlantiriladi, ular Didox'dan o'tgach o'zi yo'qoladi (o'z-o'zini sozlash);
//   • matndagi yashirin farqlar (ikki probel, ko'rinmas belgi, raqamda kirill harfi) — faylda avtomatik tozalanadi.

import { FixTarget } from './ttyControl'

export type FeatState = 'sent' | 'problem' | 'other'

export interface TripFeat {
  id: string
  date: string
  state: FeatState
  invoiceNumber?: string | null
  vehicleId: string | null
  plate: string
  carrierTin: string
  driverPinfl: string
  buyerTin: string
  district: string // "oblast:rayon" yoki ''
  products: { mxik: string; name: string; unitCode: string }[]
  /** Faylga tushadigan xom matnlar — yashirin farqlarni topish uchun */
  texts?: { label: string; value: string | null | undefined; plate?: boolean }[]
  didoxError?: string | null
  didoxErrorAt?: Date | string | null
  /** O'tgan TTY: Didox tekshiruvi payti (o'rganilgan xato shundan keyin "yechilgan" hisoblanadi) */
  checkedAt?: Date | string | null
}

export interface Hint {
  code: string
  text: string
  weight: number
  fix: FixTarget
  vehicleId?: string | null
  buyerTin?: string | null
  invoiceNumber?: string | null
  /** Umumiy xulosa uchun guruhlash kaliti (masalan, qaysi mashina) */
  key?: string
}

export interface Pattern { code: string; text: string; count: number; total: number; keys: string[]; fix: FixTarget; vehicleIds: string[]; weight: number }

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const tail = (s: string, n = 4) => (s.length > n ? '…' + s.slice(-n) : s)

// ── Matn tozalash ───────────────────────────────────────────────────────────

/** Ko'rinmas belgilar (NBSP, zero-width, tab, qator) → oddiy probel; ketma-ket probellar bitta; chetlari kesiladi */
export function cleanText(v: unknown): string {
  return String(v ?? '')
    .replace(/[  -   　\t\r\n]/g, ' ')
    .replace(/[​-‍⁠﻿­]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim()
}

/** Davlat raqamidagi kirill harflari ko'rinishi bir xil lotinga (А→A, В→B, …) — Didox lotin harfini kutadi */
const CYR_LAT: Record<string, string> = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y', а: 'A', в: 'B', е: 'E', к: 'K', м: 'M', н: 'H', о: 'O', р: 'P', с: 'C', т: 'T', х: 'X', у: 'Y' }
export function latinPlate(v: unknown): string {
  return cleanText(v).replace(/[А-Яа-яЁё]/g, ch => CYR_LAT[ch] ?? ch).toUpperCase()
}

/** Matndagi yashirin farqlar — foydalanuvchiga tushunarli ro'yxat */
export function textIssues(v: unknown, plate = false): string[] {
  const s = String(v ?? '')
  if (!s) return []
  const out: string[] = []
  if (/[  -‍  ⁠　﻿­\t\r\n]/.test(s)) out.push("ko'rinmas belgi")
  if (/ {2,}/.test(s)) out.push('ikki probel')
  if (s !== s.trim()) out.push('chetida probel')
  if (plate && /[А-Яа-яЁё]/.test(s)) out.push('kirill harfi')
  if (!plate && s.split(/[^\p{L}]+/u).some(w => /[A-Za-z]/.test(w) && /[А-Яа-яЁё]/.test(w))) out.push("bitta so'zda lotin va kirill aralash")
  return out
}

// ── Statistika ──────────────────────────────────────────────────────────────

interface Known { vehicle: Set<string>; carrier: Set<string>; driver: Set<string>; buyer: Set<string>; mxik: Set<string>; unit: Set<string>; district: Set<string>; carrier14: boolean; total: number }

function knownFrom(sent: TripFeat[]): Known {
  const k: Known = { vehicle: new Set(), carrier: new Set(), driver: new Set(), buyer: new Set(), mxik: new Set(), unit: new Set(), district: new Set(), carrier14: false, total: sent.length }
  for (const t of sent) {
    if (t.vehicleId) k.vehicle.add(t.vehicleId)
    if (t.carrierTin) k.carrier.add(t.carrierTin)
    if (t.carrierTin.length === 14) k.carrier14 = true
    if (t.driverPinfl) k.driver.add(t.driverPinfl)
    if (t.buyerTin) k.buyer.add(t.buyerTin)
    if (t.district) k.district.add(t.district)
    for (const p of t.products) { if (p.mxik) k.mxik.add(p.mxik); if (p.unitCode) k.unit.add(p.unitCode) }
  }
  return k
}

/** Ishonchli xulosa uchun kamida shuncha o'tgan TTY kerak (aks holda "hech o'tmagan" — shunchaki yangi) */
export const MIN_SENT = 5

const ms = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0)

/** O'rganilgan Didox xatolari: hali "yechilmagan" (o'sha mashina/tashuvchi/mijoz xatodan keyin o'tmagan) */
export interface Lesson { text: string; vehicleId: string | null; plate: string; carrierTin: string; buyerTin: string; at: number }
export function activeLessons(all: TripFeat[]): Lesson[] {
  const lessons: Lesson[] = all.filter(t => cleanText(t.didoxError)).map(t => ({
    text: cleanText(t.didoxError).slice(0, 300), vehicleId: t.vehicleId, plate: t.plate, carrierTin: t.carrierTin, buyerTin: t.buyerTin, at: ms(t.didoxErrorAt),
  }))
  const sent = all.filter(t => t.state === 'sent')
  return lessons.filter(l => !sent.some(s => ms(s.checkedAt) > l.at && (
    (l.vehicleId && s.vehicleId === l.vehicleId) || (l.carrierTin && s.carrierTin === l.carrierTin && !l.vehicleId) || (!l.vehicleId && !l.carrierTin && l.buyerTin && s.buyerTin === l.buyerTin)
  )))
}

function lessonHints(t: TripFeat, lessons: Lesson[]): Hint[] {
  const out: Hint[] = []
  const seen = new Set<string>()
  for (const l of lessons) {
    let by = ''
    if (l.vehicleId && l.vehicleId === t.vehicleId) by = `shu mashinada (${l.plate})`
    else if (l.carrierTin && l.carrierTin === t.carrierTin) by = `shu tashuvchida (STIR ${l.carrierTin})`
    else if (l.buyerTin && l.buyerTin === t.buyerTin) by = `shu mijozda (STIR ${l.buyerTin})`
    if (!by || seen.has(l.text)) continue
    seen.add(l.text)
    out.push({ code: 'lesson', weight: 0.97, fix: l.vehicleId === t.vehicleId || l.carrierTin === t.carrierTin ? 'vehicle' : 'customer', vehicleId: t.vehicleId, buyerTin: t.buyerTin,
      text: `Didox avval ${by} shunday xato bergan: «${l.text}»`, key: l.text })
  }
  return out
}

/**
 * Muammoli TTY'lar uchun farq belgilari (og'irlik bo'yicha kamayib) va umumiy xulosa (eng ko'p takrorlangan farqlar).
 * O'tgan TTY'lar MIN_SENT dan kam bo'lsa — faqat matn va o'rganilgan xato belgilari (statistika ishonchsiz).
 */
export function analyzeTrips(all: TripFeat[]): { hints: Record<string, Hint[]>; patterns: Pattern[]; sentCount: number; problemCount: number } {
  const sent = all.filter(t => t.state === 'sent')
  const problems = all.filter(t => t.state === 'problem')
  const k = knownFrom(sent)
  const stats = sent.length >= MIN_SENT
  const lessons = activeLessons(all)
  const attempts = new Map<string, number>()
  for (const t of all) if (t.vehicleId && t.state !== 'sent') attempts.set(t.vehicleId, (attempts.get(t.vehicleId) || 0) + 1)
  const sentByDriverDay = new Map<string, TripFeat>()
  for (const s of sent) if (s.driverPinfl) sentByDriverDay.set(`${s.driverPinfl}|${s.date}`, s)

  const hints: Record<string, Hint[]> = {}
  for (const t of problems) {
    const h: Hint[] = []
    const base = { vehicleId: t.vehicleId, buyerTin: t.buyerTin, invoiceNumber: t.invoiceNumber }
    h.push(...lessonHints(t, lessons.filter(l => l.text !== cleanText(t.didoxError))))
    if (stats) {
      if (t.vehicleId && !k.vehicle.has(t.vehicleId)) h.push({ ...base, code: 'vehicle_never', weight: 0.9, fix: 'vehicle', key: t.plate,
        text: `Mashina ${t.plate} bilan birorta TTY Didox'dan o'tmagan (${attempts.get(t.vehicleId) || 1} ta urinish) — mashina kartochkasini (model, tirkama, haydovchi, tashuvchi) Didox talabi bilan solishtiring` })
      if (t.carrierTin.length === 14 && !k.carrier14) h.push({ ...base, code: 'carrier_pinfl', weight: 0.85, fix: 'vehicle', key: t.carrierTin,
        text: `Tashuvchi o'rnida 14 xonali JShShIR (${tail(t.carrierTin)}) — o'tgan TTY'larning hammasida 9 xonali korxona STIR'i. Tashuvchi YaTT bo'lsa uning STIR'ini yozing yoki Didox'da ro'yxatdan o'tganini tekshiring` })
      else if (t.carrierTin && !k.carrier.has(t.carrierTin)) h.push({ ...base, code: 'carrier_never', weight: 0.75, fix: 'vehicle', key: t.carrierTin,
        text: `Tashuvchi (STIR ${t.carrierTin}) bilan birorta TTY o'tmagan — STIR to'g'riligini va Didox'da ro'yxatdan o'tganini tekshiring` })
      const other = t.driverPinfl ? sentByDriverDay.get(`${t.driverPinfl}|${t.date}`) : undefined
      if (other && other.vehicleId !== t.vehicleId) h.push({ ...base, code: 'driver_same_day', weight: 0.6, fix: 'vehicle', key: t.plate,
        text: `Haydovchi (JShShIR ${tail(t.driverPinfl)}) shu kuni ${other.plate} mashinasida ham — o'sha TTY o'tgan, bunisi yo'q. Mashinaga o'zining haydovchisini yozing` })
      else if (t.driverPinfl && !k.driver.has(t.driverPinfl)) h.push({ ...base, code: 'driver_never', weight: 0.5, fix: 'vehicle', key: tail(t.driverPinfl),
        text: `Haydovchi (JShShIR ${tail(t.driverPinfl)}) bilan birorta TTY o'tmagan — JShShIR to'g'riligini tekshiring` })
      if (t.buyerTin && !k.buyer.has(t.buyerTin)) h.push({ ...base, code: 'buyer_never', weight: 0.55, fix: 'customer', key: t.buyerTin,
        text: `Mijoz (STIR ${t.buyerTin}) bilan birorta TTY o'tmagan — mijoz Didox'da ro'yxatdan o'tganini va STIR'ini tekshiring` })
      for (const p of t.products) {
        if (p.unitCode && !k.unit.has(p.unitCode)) h.push({ ...base, code: 'unit_never', weight: 0.6, fix: 'settings', key: p.unitCode,
          text: `O'lchov birligi kodi ${p.unitCode} ("${p.name}") birorta o'tgan TTY'da ishlatilmagan — Sozlamalarda IKPU bo'yicha kodni tekshiring` })
        else if (p.mxik && !k.mxik.has(p.mxik)) h.push({ ...base, code: 'mxik_never', weight: 0.45, fix: 'invoice', key: p.mxik,
          text: `IKPU ${p.mxik} ("${p.name}") birorta o'tgan TTY'da uchramagan — fakturadagi IKPU to'g'riligini tekshiring` })
      }
      if (t.district && !k.district.has(t.district)) h.push({ ...base, code: 'district_never', weight: 0.3, fix: 'customer', key: t.district,
        text: `Tushirish tumani birorta o'tgan TTY'da uchramagan — mijoz manzilidagi tumanni tekshiring` })
    }
    for (const x of t.texts || []) {
      const iss = textIssues(x.value, x.plate)
      if (iss.length) h.push({ ...base, code: 'text', weight: 0.4, fix: /mahsulot|tovar/i.test(x.label) ? 'invoice' : 'vehicle', key: x.label,
        text: `${x.label}da ${iss.join(', ')} ("${cleanText(x.value)}") — fayl yaratishda avtomatik tozalanadi` })
    }
    // takrorsiz, og'irlik bo'yicha
    const uniq = new Map<string, Hint>()
    for (const x of h) if (!uniq.has(x.text)) uniq.set(x.text, x)
    hints[t.id] = [...uniq.values()].sort((a, b) => b.weight - a.weight)
  }

  // Umumiy xulosa: qaysi farq nechta muammoli TTY'da bor
  const by = new Map<string, { trips: Set<string>; keys: Set<string>; vehicles: Set<string>; fix: FixTarget; weight: number }>()
  for (const [id, list] of Object.entries(hints)) for (const x of list) {
    const g = by.get(x.code) || { trips: new Set(), keys: new Set(), vehicles: new Set(), fix: x.fix, weight: x.weight }
    g.trips.add(id); if (x.key) g.keys.add(x.key); if (x.vehicleId && x.fix === 'vehicle') g.vehicles.add(x.vehicleId)
    by.set(x.code, g)
  }
  const label: Record<string, (n: number, keys: string[]) => string> = {
    lesson: (_n, keys) => `Didox avval bergan xato takrorlanmoqda: ${keys.slice(0, 2).map(k => `«${k}»`).join('; ')}`,
    vehicle_never: (n, keys) => `${n} ta mashina birorta ham TTY'ni Didox'dan o'tkaza olmagan: ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? '…' : ''} — sabab mashina ma'lumotida`,
    carrier_pinfl: () => "Tashuvchi o'rnida JShShIR (14 xonali) — o'tganlarda doim 9 xonali STIR",
    carrier_never: n => `${n} ta tashuvchi bilan birorta TTY o'tmagan — Didox'da ro'yxatdan o'tmagan bo'lishi mumkin`,
    driver_same_day: () => "Bir haydovchi bir kunda ikki mashinada — bittasi o'tgan, ikkinchisi yo'q",
    driver_never: n => `${n} ta haydovchi bilan birorta TTY o'tmagan`,
    buyer_never: n => `${n} ta mijoz bilan birorta TTY o'tmagan`,
    unit_never: (_n, keys) => `Yangi o'lchov birligi kodi: ${keys.join(', ')}`,
    mxik_never: (_n, keys) => `Yangi IKPU: ${keys.slice(0, 5).join(', ')}`,
    district_never: n => `${n} ta yangi tushirish tumani`,
    text: () => "Matnda yashirin farq (ikki probel, ko'rinmas belgi, kirill harfi) — faylda avtomatik tozalanadi",
  }
  const patterns: Pattern[] = [...by.entries()].map(([code, g]) => {
    const keys = [...g.keys]
    return { code, text: (label[code] || (() => code))(keys.length, keys), count: g.trips.size, total: problems.length, keys, fix: g.fix, vehicleIds: [...g.vehicles], weight: g.weight }
  }).sort((a, b) => b.count * b.weight - a.count * a.weight)

  return { hints, patterns, sentCount: sent.length, problemCount: problems.length }
}

/**
 * Yangi fayldan OLDIN xavf: tarixda muammosi bor-u hali birorta o'tmagan mashina/tashuvchi/mijoz,
 * o'rganilgan Didox xatolari, 14 xonali tashuvchi. Yangi (tarixsiz) mashina xavf emas.
 */
export function preflightRisks(history: TripFeat[], next: TripFeat[]): string[] {
  const sent = history.filter(t => t.state === 'sent')
  const bad = history.filter(t => t.state === 'problem')
  const k = knownFrom(sent)
  const lessons = activeLessons(history)
  const badVehicle = new Set(bad.map(t => t.vehicleId).filter(Boolean) as string[])
  const badCarrier = new Set(bad.map(t => t.carrierTin).filter(Boolean))
  const badBuyer = new Set(bad.map(t => t.buyerTin).filter(Boolean))
  const out: string[] = []
  for (const t of next) {
    for (const l of lessonHints(t, lessons)) out.push(`${t.plate}: ${l.text}`)
    if (t.vehicleId && badVehicle.has(t.vehicleId) && !k.vehicle.has(t.vehicleId)) out.push(`${t.plate}: bu mashina bilan avvalgi TTY'lar Didox'dan o'tmagan, birortasi ham o'tmagan — mashina kartochkasini tekshiring`)
    if (t.carrierTin && badCarrier.has(t.carrierTin) && !k.carrier.has(t.carrierTin)) out.push(`${t.plate}: tashuvchi (STIR ${t.carrierTin}) bilan TTY'lar Didox'dan o'tmagan`)
    if (t.carrierTin.length === 14 && sent.length >= MIN_SENT && !k.carrier14) out.push(`${t.plate}: tashuvchi o'rnida 14 xonali JShShIR — o'tgan TTY'larda doim 9 xonali STIR`)
    if (t.buyerTin && badBuyer.has(t.buyerTin) && !k.buyer.has(t.buyerTin)) out.push(`Mijoz STIR ${t.buyerTin}: avvalgi TTY'lari Didox'dan o'tmagan`)
  }
  return [...new Set(out)]
}

// ── Ko'p tovarli TTY ────────────────────────────────────────────────────────

/** O'lchov birligi nomidan og'irlik (tonna): tonna → o'zi, kg → /1000, boshqasi (dona, qop) — null */
export function weightTons(unitName: string | null | undefined, qty: number): number | null {
  const u = cleanText(unitName).toLowerCase().replace(/\.$/, '')
  if (!u || /^(t|т|tn|тн|tonna|тонна|тонн|ton|tonn)$/.test(u) || /tonn|тонн/.test(u)) return qty
  if (/^(kg|кг)$|kilogram|килограмм/.test(u)) return Math.round(qty * 1000) / 1_000_000
  return null
}

/**
 * Reys miqdorini tovarlarga bo'lish: faktura nisbati bo'yicha, 3 xona; yaxlitlash qoldig'i oxirgi tovarga —
 * yig'indi reys miqdoriga ANIQ teng (Didox'da farq chiqmasin).
 */
export function splitQty(total: number, itemQtys: number[]): number[] {
  const n = itemQtys.length
  if (!n) return []
  const sum = itemQtys.reduce((s, q) => s + (Number(q) || 0), 0)
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  const out = itemQtys.map(q => r3(total * (sum > 0 ? (Number(q) || 0) / sum : 1 / n)))
  const diff = r3(total - out.reduce((s, q) => s + q, 0))
  if (diff) out[n - 1] = r3(out[n - 1] + diff)
  return out
}
