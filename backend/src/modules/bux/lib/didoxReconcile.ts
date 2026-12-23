// Didox bilan solishtirish: sayt yaratgan ETTN fayli (reyslar) ↔ Didox'dan yuklab olingan "yuborilgan TTY" ro'yxati.
// Didox eksport ustunlarining nomiga TAYANILMAYDI — ustunlar ma'lumotning o'zidan topiladi:
//   raqam ustuni — bizning TTY raqamlari eng ko'p uchragan ustun;
//   sana / xaridor STIR — topilgan qatorlarda bizning sana / xaridor STIR'i eng ko'p mos kelgan ustun;
//   jo'natuvchi STIR — korxona STIR'i eng ko'p uchragan ustun; holat — sarlavha yoki holat so'zlari.
// Begona qatorlar (boshqa korxona, bu faylda yo'q raqam — eski yoki Didox'ning o'zida yaratilgan) va
// raqami mos-u sanasi/xaridori boshqa ("shubhali") qatorlar reysni "yuborilgan" qilmaydi.

export type Cell = string | number | Date | boolean | null | undefined
export interface ReconTrip { id: string; ttnNumber: string; date: string; buyerTin: string; itemRows?: number }
export type RowKind = 'sent' | 'draft' | 'rejected' | 'suspect' | 'foreign'
export type TripState = 'sent' | 'draft' | 'rejected' | 'missing'
export interface RowResult { row: number; number: string; kind: RowKind; reason?: string; tripId?: string }
export interface ReconColumns { number: number; date: number | null; sender: number | null; buyer: number | null; status: number | null; headerRow: number | null }
export interface ReconResult {
  columns: ReconColumns
  /** Ro'yxat qamragan davr (sana ustunidagi eng kichik/katta sana) — shu oraliqdagi topilmagan TTY "o'tmagan" hisoblanadi */
  coverage: { from: string; to: string } | null
  rows: RowResult[]
  trips: Record<string, TripState>
  duplicates: string[]
  warnings: string[]
}

export class ReconError extends Error {}

const digits = (v: Cell) => String(v ?? '').replace(/\D/g, '')

/** TTY raqami: bo'shliqlar, "№"/"N" old qo'shimchasi va katta-kichik harf farqi olib tashlanadi */
export function normNo(v: Cell): string {
  if (v === null || v === undefined || v instanceof Date || typeof v === 'boolean') return ''
  return String(v).trim().replace(/^(№|N[o°º]?\.?)\s*/i, '').replace(/\s+/g, '').toUpperCase()
}

/** Sana → 'YYYY-MM-DD' (Excel sana, serial raqam, dd.mm.yyyy, yyyy-mm-dd, dd/mm/yyyy, vaqti bilan ham) */
export function normDate(v: Cell): string {
  const p = (n: number) => String(n).padStart(2, '0')
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : `${v.getUTCFullYear()}-${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}`
  if (typeof v === 'number') {
    if (v < 30000 || v > 80000) return ''
    const d = new Date(Math.round((v - 25569) * 86400000))
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`
  }
  const t = String(v ?? '').trim()
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?!\d)/)
  if (m) return `${m[3]}-${p(+m[2])}-${p(+m[1])}`
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?!\d)/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : ''
}

const REJECTED = /отмен|недейств|возвращ|qaytaril|қайтарил|рад\s*эт|бекор|отклон|отказ|аннул|удал|отозв|rad\s*etil|bekor|o.?chiril|reject|cancel|delet|revok/i
const DRAFT = /черновик|не\s*отправ|qoralama|yuborilmagan|draft|saqlangan/i
const STATUS_WORD = /отправ|подпис|принят|отклон|черновик|аннул|ожида|yuborilgan|imzolangan|qabul|rad|qoralama|kutil|sent|signed|accepted|rejected|draft|pending/i
const STATUS_HEAD = /статус|состояни|holat|status/i

export function statusKind(v: Cell): 'sent' | 'draft' | 'rejected' {
  const t = String(v ?? '')
  if (REJECTED.test(t)) return 'rejected'
  if (DRAFT.test(t)) return 'draft'
  return 'sent'
}

/** Bu sayt yaratgan Didox IMPORT fayli (ro'yxat emas) — uni solishtirishga berish hamma reysni "yuborilgan" qilib qo'yardi */
export function looksLikeImportTemplate(rows: Cell[][], templateHeader: string[][]): boolean {
  const sig = new Set(templateHeader.flat().map(h => String(h || '').trim()).filter(h => h.length > 3))
  for (const r of rows.slice(0, 6)) {
    if (r.filter(c => sig.has(String(c ?? '').trim())).length >= 10) return true
  }
  return false
}

function bestColumn(width: number, skip: Set<number>, score: (col: number) => number): { col: number; hits: number } {
  let col = -1, hits = 0
  for (let c = 0; c < width; c++) {
    if (skip.has(c)) continue
    const h = score(c)
    if (h > hits) { hits = h; col = c }
  }
  return { col, hits }
}

export function reconcileDidox(rows: Cell[][], trips: ReconTrip[], companyTin: string): ReconResult {
  const warnings: string[] = []
  const company = digits(companyTin)
  const byNo = new Map<string, ReconTrip[]>()
  for (const t of trips) {
    const k = normNo(t.ttnNumber)
    if (!byNo.has(k)) byNo.set(k, [])
    byNo.get(k)!.push(t)
  }
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0)

  // 1) Raqam ustuni — bizning TTY raqamlari eng ko'p uchragan ustun
  const num = bestColumn(width, new Set(), c => rows.filter(r => byNo.has(normNo(r[c]))).length)
  if (num.col < 0) throw new ReconError("Faylda bu ETTN faylidagi birorta TTY raqami topilmadi — Didox'dan to'g'ri ro'yxat yuklanganini tekshiring")
  const N = num.col

  // Sarlavha qatori — raqam ustunidagi birinchi mos qatordan oldingi, matnli qator (bo'lsa)
  const firstHit = rows.findIndex(r => byNo.has(normNo(r[N])))
  let headerRow: number | null = null
  for (let i = firstHit - 1; i >= 0 && i >= firstHit - 6; i--) {
    if (rows[i].filter(c => typeof c === 'string' && c.trim() && !/^\d+$/.test(c.trim())).length >= 2) { headerRow = i; break }
  }
  const dataStart = headerRow === null ? 0 : headerRow + 1
  const data = rows.map((r, i) => ({ r, i })).filter(x => x.i >= dataStart && normNo(x.r[N]))
  const matched = data.filter(x => byNo.has(normNo(x.r[N])))
  const pickTrip = (no: string) => byNo.get(no)![0]

  const used = new Set([N])
  // 2) Sana ustuni
  const dt = bestColumn(width, used, c => matched.filter(x => byNo.get(normNo(x.r[N]))!.some(t => normDate(x.r[c]) === t.date)).length)
  const D = dt.hits >= Math.ceil(matched.length / 2) ? dt.col : null
  if (D !== null) used.add(D)
  else warnings.push("Sana ustuni aniqlanmadi — sana bo'yicha tekshirilmadi")
  // 3) Xaridor STIR ustuni
  const by = bestColumn(width, used, c => matched.filter(x => byNo.get(normNo(x.r[N]))!.some(t => digits(x.r[c]) === digits(t.buyerTin))).length)
  const B = by.hits >= Math.ceil(matched.length / 2) ? by.col : null
  if (B !== null) used.add(B)
  else warnings.push("Xaridor STIR ustuni aniqlanmadi — xaridor bo'yicha tekshirilmadi")
  // 4) Jo'natuvchi (korxona) STIR ustuni
  let S: number | null = null
  if (company) {
    const se = bestColumn(width, used, c => matched.filter(x => digits(x.r[c]) === company).length)
    S = se.hits >= Math.ceil(matched.length / 2) ? se.col : null
    if (S !== null) used.add(S)
  }
  // 5) Holat ustuni — sarlavhadan, bo'lmasa holat so'zlari ko'p uchragan ustun
  let ST: number | null = null
  if (headerRow !== null) {
    const h = rows[headerRow].findIndex((c, i) => !used.has(i) && STATUS_HEAD.test(String(c ?? '')))
    if (h >= 0) ST = h
  }
  if (ST === null && data.length) {
    const st = bestColumn(width, used, c => data.filter(x => typeof x.r[c] === 'string' && STATUS_WORD.test(String(x.r[c]))).length)
    if (st.hits >= Math.ceil(data.length / 2)) ST = st.col
  }

  const out: RowResult[] = []
  const sentRows = new Map<string, number>()
  const state: Record<string, TripState> = {}
  for (const t of trips) state[t.id] = 'missing'
  const rank: Record<TripState, number> = { missing: 0, rejected: 1, draft: 2, sent: 3 }

  for (const { r, i } of data) {
    const no = normNo(r[N])
    const rowNo = i + 1
    if (S !== null) {
      const s = digits(r[S])
      if (s && s !== company) { out.push({ row: rowNo, number: no, kind: 'foreign', reason: `boshqa jo'natuvchi (STIR ${s})` }); continue }
    }
    const cands = byNo.get(no)
    if (!cands) { out.push({ row: rowNo, number: no, kind: 'foreign', reason: "bu faylda yo'q raqam — eski yoki Didox'ning o'zida yaratilgan TTY" }); continue }
    const d = D !== null ? normDate(r[D]) : ''
    const b = B !== null ? digits(r[B]) : ''
    const trip = cands.find(t => (!d || d === t.date) && (!b || b === digits(t.buyerTin)))
    if (!trip) {
      const t0 = pickTrip(no)
      const why: string[] = []
      if (d && d !== t0.date) why.push(`sana ${d.split('-').reverse().join('.')} (bizda ${t0.date.split('-').reverse().join('.')})`)
      if (b && b !== digits(t0.buyerTin)) why.push(`xaridor STIR ${b} (bizda ${digits(t0.buyerTin)})`)
      out.push({ row: rowNo, number: no, kind: 'suspect', reason: `raqam mos, lekin ${why.join(', ')} — boshqa TTY bo'lishi mumkin` })
      continue
    }
    const kind = ST !== null ? statusKind(r[ST]) : 'sent'
    out.push({ row: rowNo, number: no, kind, tripId: trip.id })
    if (rank[kind] > rank[state[trip.id]]) state[trip.id] = kind
    if (kind === 'sent') sentRows.set(trip.id, (sentRows.get(trip.id) || 0) + 1)
  }

  // Takror: Didox'da bir TTY kutilganidan ko'p qatorda (har tovar alohida qator bo'lishi mumkin — shuni hisobga olib)
  const duplicates = trips.filter(t => (sentRows.get(t.id) || 0) > Math.max(1, t.itemRows || 1)).map(t => t.ttnNumber)
  if (duplicates.length) warnings.push(`${duplicates.length} ta TTY Didox ro'yxatida bir necha marta uchradi — ikki marta yuborilgan bo'lishi mumkin`)

  // Davr — faqat BIZNING TTY'larimizga mos kelgan qatorlar sanasidan (arxivdagi eski/begona hujjat davrni cho'zmasin)
  let coverage: { from: string; to: string } | null = null
  const tripDate = new Map(trips.map(t => [t.id, t.date]))
  const ds = out.filter(x => x.tripId).map(x => tripDate.get(x.tripId!)!).filter(Boolean).sort()
  if (ds.length) coverage = { from: ds[0], to: ds[ds.length - 1] }
  return { columns: { number: N, date: D, sender: S, buyer: B, status: ST, headerRow }, coverage, rows: out, trips: state, duplicates, warnings }
}

// ── Didox hujjatlar arxivi (zip) — har TTY'ning rasmiy JSON'i (Roaming waybill) ──
// Kalitlar katta-kichik harfda kelishi mumkin (WaybillDoc / waybilldoc) — farqsiz o'qiladi.

/** Arxivdagi JSON'dan qurilgan "qatorlar" sarlavhasi (ustun tartibi waybillRow bilan bir xil) */
export const WAYBILL_HEADER: Cell[] = ['TTY raqami', 'TTY sanasi', "Jo'natuvchi STIR", 'Qabul qiluvchi STIR', 'Holat', 'Mashina']

function pick(o: any, ...path: string[]): any {
  let cur = o
  for (const key of path) {
    if (!cur || typeof cur !== 'object') return undefined
    const k = Object.keys(cur).find(x => x.toLowerCase() === key.toLowerCase())
    cur = k === undefined ? undefined : cur[k]
  }
  return cur
}

/** TTY (waybill) JSON → qator; hisob-faktura va boshqa hujjat → null */
export function waybillRow(doc: unknown): Cell[] | null {
  const no = pick(doc, 'WaybillDoc', 'WaybillNo')
  if (no === undefined || no === null || String(no).trim() === '') return null
  return [
    String(no).trim(),
    String(pick(doc, 'WaybillDoc', 'WaybillDate') ?? ''),
    String(pick(doc, 'Consignor', 'TinOrPinfl') ?? ''),
    String(pick(doc, 'Consignee', 'TinOrPinfl') ?? ''),
    'Yuborilgan',
    String(pick(doc, 'Roadway', 'Truck', 'RegNo') ?? ''),
  ]
}

/**
 * Bir necha manba (har Excel va arxiv JSON'lari) natijasini birlashtirish — ustun tartibi har manbada boshqa,
 * shuning uchun har biri alohida solishtiriladi; reys holati eng yuqorisi (sent > draft > rejected > missing).
 */
export function mergeRecon(parts: ReconResult[]): ReconResult {
  const rank: Record<TripState, number> = { missing: 0, rejected: 1, draft: 2, sent: 3 }
  const trips: Record<string, TripState> = {}
  for (const p of parts) for (const [id, st] of Object.entries(p.trips)) if (!trips[id] || rank[st] > rank[trips[id]]) trips[id] = st
  const cov = parts.map(p => p.coverage).filter(Boolean) as { from: string; to: string }[]
  return {
    columns: parts[0].columns,
    coverage: cov.length ? { from: cov.map(c => c.from).sort()[0], to: cov.map(c => c.to).sort().reverse()[0] } : null,
    rows: parts.flatMap(p => p.rows),
    trips,
    duplicates: [...new Set(parts.flatMap(p => p.duplicates))],
    warnings: [...new Set(parts.flatMap(p => p.warnings))],
  }
}
