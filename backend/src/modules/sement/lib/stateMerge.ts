// Holatlarni birlashtirish (bir vaqtda ishlash to'qnashuvi) — SEMENT dasturidan ko'chirilgan.
//
// Client butun holatni bitta PUT bilan yuboradi. Ikki xodim bir vaqtda ishlasa, ikkinchisining
// nusxasida birinchisining ishi yo'q — ustiga yozilsa yo'qoladi. Shuning uchun server versiyasi
// bilan BIRLASHTIRAMIZ:
//   1) QATOR darajasi — id bo'yicha (boshqa xodim qo'shgan sotuv yo'qolmaydi).
//   2) QATOR ICHIDAGI ro'yxat — to'lovlar (payments) / avans sarflari (usages): ikkala ro'yxat
//      birlashtiriladi, yig'indi (paid/used) qayta hisoblanadi (kassa va qarz muvozanati buzilmasin).
//   3) HOSILA maydon — workers[].paid oylik to'lovlaridan qayta hisoblanadi.
// O'CHIRISH: client o'chirilgan id larni (tombstone) yuboradi — ro'yxatdagi id qayta tiklanmaydi.

export type Row = Record<string, any>
export type State = Record<string, any>
export interface Tombstone { key: string; id: any; at: number }

export const ROW_LISTS: Record<string, { list: string; sum: string }[]> = {
  debt_rows: [{ list: 'payments', sum: 'paid' }],
  advance_rows: [{ list: 'usages', sum: 'used' }],
}

// "kalit → qiymat" bo'limlari: kalitlar bo'yicha birlashtiriladi
const MERGE_MAPS = new Set(['brand_type_map'])

export const TOMBSTONE_TTL = 30 * 24 * 60 * 60 * 1000 // 30 kun

const isRow = (x: any): x is Row => !!x && typeof x === 'object' && !Array.isArray(x) && x.id !== undefined
const isRowArray = (v: any): v is Row[] => Array.isArray(v) && v.every(isRow)
const isPlainMap = (v: any): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: any): number => { const n = Number(v); return isFinite(n) ? n : 0 }

export function mergeById(clientList: any, serverList: any): any[] {
  const a: any[] = Array.isArray(clientList) ? clientList : []
  const b: any[] = Array.isArray(serverList) ? serverList : []
  if (!b.length) return a
  const seen = new Set(a.filter(isRow).map(x => x.id))
  const extra = b.filter(x => isRow(x) && !seen.has(x.id))
  return extra.length ? [...a, ...extra] : a
}

function mergeRow(clientRow: Row, serverRow: Row | undefined, specs?: { list: string; sum: string }[]): Row {
  if (!serverRow || !specs || !specs.length) return clientRow
  let out = clientRow
  for (const { list, sum } of specs) {
    const merged = mergeById(clientRow[list], serverRow[list])
    if (merged === clientRow[list] || merged.length === (clientRow[list] || []).length) continue
    out = { ...out, [list]: merged, [sum]: merged.reduce((s, x) => s + num(x.amount), 0) }
  }
  return out
}

function mergeRows(serverArr: Row[], clientArr: Row[], specs: any, deletedIds: Set<any>): Row[] {
  const byServerId = new Map(serverArr.filter(isRow).map(r => [r.id, r]))
  const out = clientArr.map(r => (isRow(r) ? mergeRow(r, byServerId.get(r.id), specs) : r))
  const clientIds = new Set(clientArr.filter(isRow).map(r => r.id))
  const extra = serverArr.filter(r => isRow(r) && !clientIds.has(r.id) && !deletedIds.has(r.id))
  return extra.length ? [...out, ...extra] : out
}

// workers[].paid — salary_payments dan hosila
export function recomputeWorkerPaid(state: State): State {
  if (!Array.isArray(state.workers) || !Array.isArray(state.salary_payments)) return state
  const byWorker = new Map<any, number>()
  for (const p of state.salary_payments) {
    if (!p || p.workerId === undefined) continue
    byWorker.set(p.workerId, (byWorker.get(p.workerId) || 0) + num(p.amount))
  }
  return {
    ...state,
    workers: state.workers.map((w: Row) =>
      byWorker.has(w.id) || w.paid !== undefined ? { ...w, paid: byWorker.get(w.id) || 0 } : w),
  }
}

// O'chirilganlar ro'yxati: client yuborganlarini qo'shib, 30 kundan eskilarini tashlaymiz
export function mergeTombstones(oldList: any, clientList: any, now = Date.now()): Tombstone[] {
  const byKey = new Map<string, Tombstone>()
  const put = (t: any) => {
    if (!t || t.id === undefined) return
    const key = `${t.key || ''}:${t.id}`
    const at = num(t.at) || now
    if (now - at > TOMBSTONE_TTL) return
    const prev = byKey.get(key)
    if (!prev || at > prev.at) byKey.set(key, { key: t.key || '', id: t.id, at })
  }
  ;(Array.isArray(oldList) ? oldList : []).forEach(put)
  ;(Array.isArray(clientList) ? clientList : []).forEach(put)
  return [...byKey.values()]
}

export function mergeStates(serverState: State, clientState: State, tombstones: Tombstone[] = []): State {
  const deletedByKey = new Map<string, Set<any>>()
  for (const t of tombstones) {
    if (!t || t.id === undefined) continue
    const k = t.key || ''
    if (!deletedByKey.has(k)) deletedByKey.set(k, new Set())
    deletedByKey.get(k)!.add(t.id)
  }
  const emptySet = new Set<any>()
  const out: State = { ...clientState }
  for (const [key, clientVal] of Object.entries(clientState)) {
    const serverVal = serverState[key]
    if (isRowArray(clientVal) && isRowArray(serverVal)) {
      out[key] = mergeRows(serverVal, clientVal, ROW_LISTS[key], deletedByKey.get(key) || emptySet)
    } else if (MERGE_MAPS.has(key) && isPlainMap(clientVal) && isPlainMap(serverVal)) {
      out[key] = { ...serverVal, ...clientVal }
    }
  }
  for (const [key, serverVal] of Object.entries(serverState)) {
    if (out[key] === undefined) out[key] = serverVal
  }
  return recomputeWorkerPaid(out)
}
