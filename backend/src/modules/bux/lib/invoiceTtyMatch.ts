// Buxgalteriya / ETTN — "Qaysi fakturaga TTY yozilgan, qaysiga yo'q" (pure).
//
// Didox hujjatlar arxividagi TTY (waybill) JSON'ida faktura raqami YO'Q — moslash 3 bosqichda:
//   1) aniq: TTY raqami = "faktura raqami" yoki "faktura raqami-N" va xaridor STIR'i bir xil (saytda yaratilganlar shunday);
//   2) aniq: fakturadagi waybillLocalIds ichida TTY'ning localId'si;
//   3) taxminiy: xaridor STIR'i + TTY sanasi faktura sanasidan 0..maxDays kun keyin + IKPU kesishadi
//      (shartnoma raqami mos kelsa ustun), fakturaning hali yopilmagan miqdoriga.
// Miqdor IKPU bo'yicha solishtiriladi (fakturada IKPU bo'lmasa — umumiy): to'liq / qisman / yozilmagan.

export interface MInvoice {
  id: string
  invoiceNumber: string
  invoiceDate: string // YYYY-MM-DD
  buyerTin: string
  contractNumber?: string | null
  quantity: number
  items: { mxik: string; qty: number }[]
  waybillLocalIds?: string[]
  /** "To'liq" uchun ruxsat etilgan farq (m³ ↔ tonna yaxlitlashi) */
  tolerance?: number
}

export interface MWaybill {
  no: string
  date: string // YYYY-MM-DD
  sellerTin: string
  buyerTin: string
  contractNo: string
  localId: string
  plate: string
  products: { mxik: string; amount: number }[]
}

export type TtyCover = 'full' | 'partial' | 'none'

export interface InvoiceCover { status: TtyCover; qty: number; numbers: string[]; match: 'exact' | 'probable' | null }

export interface MatchResult {
  perInvoice: Record<string, InvoiceCover>
  /** Hech bir fakturaga bog'lanmagan (bizning korxona yuborgan) TTY'lar */
  orphans: MWaybill[]
  /** Boshqa korxona yuborgan TTY'lar (arxivga tasodifan tushgan) */
  foreign: number
  /** Solishtirilgan davr (shu oraliqdagi fakturalar baholanadi) */
  period: { from: string; to: string } | null
}

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
const num = (v: unknown) => { const x = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(x) ? x : 0 }
const r3 = (x: number) => Math.round(x * 1000) / 1000
const dayOf = (v: unknown) => {
  const s = str(v)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  if (/^\d{2}\.\d{2}\.\d{4}/.test(s)) return s.slice(0, 10).split('.').reverse().join('-')
  return ''
}
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000)
const normNo = (s: string) => s.replace(/\s+/g, '').replace(/[№#]/g, '').toUpperCase()

/** Kalit katta-kichik harfga qaramay (Didox arxivi — kichik harf, API — camelCase) */
function pick(o: any, ...path: string[]): any {
  let cur = o
  for (const key of path) {
    if (!cur || typeof cur !== 'object') return undefined
    const k = Object.keys(cur).find(x => x.toLowerCase() === key.toLowerCase())
    cur = k === undefined ? undefined : cur[k]
  }
  return cur
}

/** TTY (waybill) JSON → MWaybill; boshqa hujjat → null */
export function parseWaybill(doc: unknown): MWaybill | null {
  const no = str(pick(doc, 'WaybillDoc', 'WaybillNo'))
  if (!no) return null
  const groups: any[] = pick(doc, 'Roadway', 'ProductGroups') || []
  const products: MWaybill['products'] = []
  for (const g of Array.isArray(groups) ? groups : []) {
    const list: any[] = pick(g, 'ProductInfo', 'Products') || []
    for (const p of Array.isArray(list) ? list : []) {
      const amount = num(pick(p, 'Amount'))
      if (amount > 0) products.push({ mxik: digits(pick(p, 'CatalogCode')), amount })
    }
  }
  return {
    no,
    date: dayOf(pick(doc, 'WaybillDoc', 'WaybillDate')),
    sellerTin: digits(pick(doc, 'Consignor', 'TinOrPinfl')),
    buyerTin: digits(pick(doc, 'Consignee', 'TinOrPinfl')),
    contractNo: str(pick(doc, 'ContractDoc', 'ContractNo')),
    localId: str(pick(doc, 'WaybillLocalId')).toLowerCase(),
    plate: str(pick(doc, 'Roadway', 'Truck', 'RegNo')),
    products,
  }
}

/** Fakturadagi bog'langan TTY localId'lari (Roaming: waybillLocalIds) */
export function facturaWaybillIds(doc: unknown): string[] {
  const v = pick(doc, 'WaybillLocalIds')
  return Array.isArray(v) ? v.map(x => str(x).toLowerCase()).filter(Boolean) : []
}

/** Bir xil TTY bir necha marta (versiya/takror) — raqam+sana+xaridor bo'yicha bittasi */
function dedupe(list: MWaybill[]): MWaybill[] {
  const m = new Map<string, MWaybill>()
  for (const w of list) m.set(`${normNo(w.no)}|${w.date}|${w.buyerTin}`, w)
  return [...m.values()]
}

/** TTY raqamidan faktura raqami nomzodlari: "3257-3" → ["3257-3", "3257"] */
function numberKeys(no: string): string[] {
  const n = normNo(no)
  const m = n.match(/^(.+)-(\d{1,3})$/)
  return m ? [n, m[1]] : [n]
}

/**
 * opts.period — arxiv qamragan davr (fakturalar ham bo'lsa, ularning sanasi ham kiradi); berilmasa TTY sanalaridan.
 * Davrdagi har faktura baholanadi: TTY'si bo'lmasa — "none".
 */
export function matchInvoiceTty(invoices: MInvoice[], waybillsRaw: MWaybill[], companyTin: string, opts: { maxDays?: number; period?: { from: string; to: string } | null } = {}): MatchResult {
  const maxDays = opts.maxDays ?? 10
  const company = digits(companyTin)
  const all = dedupe(waybillsRaw.filter(w => w.no && w.date))
  const ours = company ? all.filter(w => w.sellerTin === company) : all
  const foreign = all.length - ours.length
  const dates = ours.map(w => w.date).sort()
  const period = opts.period || (dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null)
  if (!period) return { perInvoice: {}, orphans: [], foreign, period: null }
  // TTY sanasi faktura sanasidan keyin bo'ladi — davr boshidan maxDays oldingi fakturalar ham shu TTY'larga tegishli bo'lishi mumkin,
  // lekin ularning boshqa TTY'lari arxivda bo'lmasligi mumkin: baholash faqat [davr boshi, davr oxiri] oralig'idagi fakturalar
  const scope = invoices.filter(i => i.invoiceDate >= period.from && i.invoiceDate <= period.to)
  const pool = invoices.filter(i => i.invoiceDate >= shift(period.from, -maxDays) && i.invoiceDate <= period.to)

  // Har faktura bo'yicha ehtiyoj (IKPU → miqdor) va qoplangan miqdor
  const need = new Map<string, Map<string, number>>()
  const got = new Map<string, Map<string, number>>()
  const nums = new Map<string, string[]>()
  const how = new Map<string, 'exact' | 'probable'>()
  for (const inv of pool) {
    const m = new Map<string, number>()
    const withMxik = inv.items.filter(it => digits(it.mxik))
    if (withMxik.length) for (const it of withMxik) m.set(digits(it.mxik), r3((m.get(digits(it.mxik)) || 0) + it.qty))
    else m.set('*', inv.quantity)
    need.set(inv.id, m)
    got.set(inv.id, new Map())
  }
  const add = (inv: MInvoice, w: MWaybill, kind: 'exact' | 'probable') => {
    const n = need.get(inv.id)!, g = got.get(inv.id)!
    for (const p of w.products) {
      const key = n.has('*') ? '*' : n.has(p.mxik) ? p.mxik : null
      if (key) g.set(key, r3((g.get(key) || 0) + p.amount))
    }
    nums.set(inv.id, [...(nums.get(inv.id) || []), w.no])
    if (how.get(inv.id) !== 'exact') how.set(inv.id, kind)
  }
  const left = (inv: MInvoice, mxik: string) => {
    const n = need.get(inv.id)!, g = got.get(inv.id)!
    const key = n.has('*') ? '*' : mxik
    return (n.get(key) || 0) - (g.get(key) || 0)
  }

  const byNo = new Map<string, MInvoice[]>()
  for (const inv of pool) { const k = `${normNo(inv.invoiceNumber)}|${digits(inv.buyerTin)}`; byNo.set(k, [...(byNo.get(k) || []), inv]) }
  const byLocal = new Map<string, MInvoice>()
  for (const inv of pool) for (const id of inv.waybillLocalIds || []) byLocal.set(id, inv)

  const rest: MWaybill[] = []
  for (const w of ours) {
    // 1) raqam bo'yicha
    let hit: MInvoice | undefined
    for (const k of numberKeys(w.no)) {
      const cands = (byNo.get(`${k}|${w.buyerTin}`) || []).filter(i => i.invoiceDate <= w.date || !w.date)
      if (cands.length) { hit = cands.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate))[0]; break }
    }
    // 2) fakturadagi havola
    if (!hit && w.localId) hit = byLocal.get(w.localId)
    if (hit) add(hit, w, 'exact'); else rest.push(w)
  }

  // 3) taxminiy: eski TTY'dan boshlab, eng eski ochiq fakturaga
  const orphans: MWaybill[] = []
  for (const w of rest.sort((a, b) => a.date.localeCompare(b.date))) {
    const mx = new Set(w.products.map(p => p.mxik))
    const cands = pool.filter(i => digits(i.buyerTin) === w.buyerTin && i.invoiceDate <= w.date && days(i.invoiceDate, w.date) <= maxDays)
      .filter(i => { const n = need.get(i.id)!; return n.has('*') || [...mx].some(x => n.has(x)) })
      .filter(i => w.products.some(p => left(i, p.mxik) > 0.0005))
      .sort((a, b) => {
        const ca = a.contractNumber && normNo(a.contractNumber) === normNo(w.contractNo) ? 0 : 1
        const cb = b.contractNumber && normNo(b.contractNumber) === normNo(w.contractNo) ? 0 : 1
        return ca - cb || a.invoiceDate.localeCompare(b.invoiceDate)
      })
    if (cands[0]) add(cands[0], w, 'probable'); else orphans.push(w)
  }

  const perInvoice: Record<string, InvoiceCover> = {}
  // Davrdagi hamma faktura + davrdan oldingi, lekin shu arxivdagi TTY bog'langan fakturalar
  const evaluated = [...scope, ...pool.filter(i => !scope.includes(i) && nums.has(i.id))]
  for (const inv of evaluated) {
    const n = need.get(inv.id)!, g = got.get(inv.id)!
    const needTotal = [...n.values()].reduce((s, x) => s + x, 0)
    const covered = [...n.entries()].reduce((s, [k, q]) => s + Math.min(q, g.get(k) || 0), 0)
    const qty = r3([...g.values()].reduce((s, x) => s + x, 0))
    const status: TtyCover = covered <= 0.0005 ? 'none' : covered >= needTotal - (inv.tolerance ?? 0.001) ? 'full' : 'partial'
    perInvoice[inv.id] = { status, qty, numbers: nums.get(inv.id) || [], match: how.get(inv.id) || null }
  }
  return { perInvoice, orphans, foreign, period }
}

function shift(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10)
}

/**
 * Yangi TTY raqami: "faktura-N", Didox'da (yoki saytda) band raqamlar o'tkazib yuboriladi.
 * used — shu fakturaning band TTY raqamlari; counter — shu fakturada nechanchi yangi TTY.
 */
export function nextTtyNumber(invoiceNumber: string, used: Set<string>, counter: { n: number }): string {
  for (;;) {
    counter.n += 1
    const no = `${invoiceNumber}-${counter.n}`
    if (!used.has(normNo(no))) { used.add(normNo(no)); return no }
  }
}
export const ttyNoKey = normNo
