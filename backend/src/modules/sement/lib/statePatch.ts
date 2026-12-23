// Faqat O'ZGARGAN yozuvlarni saqlash (PATCH /state) — sof mantiq, testlanadi.
//
// Eski usulda client butun holatni yuborardi: sahifasi yangilanmagan xodim boshqa odamning tuzatishini
// o'zining eski nusxasi bilan qaytarib yuborardi. Endi client faqat o'zi o'zgartirgan MAYDONLARNI yuboradi,
// server ularni ENG OXIRGI holatga qo'llaydi.
//
// O'zgarish ko'rinishlari (client tomoni — frontend/src/modules/sement/lib/statePatch.js, qoidalar bir xil;
// umumiy misollar: lib/__fixtures__/patch-cases.json, ikkala testda ham o'qiladi):
//   { key, up: [qator], set: [{ id, f: {maydon}, x: [olib tashlangan maydon], l: { payments: { up, del } } }], del: [id] }
//   { key, map: { f, x } }        — oddiy obyekt (sozlama, ochilish qoldig'i)
//   { key, list: { add, del } }   — oddiy ro'yxat (sement turlari)
//   { key, val }                  — bo'lim butunlay
//
// Kim nimani ko'rmaganini bilish uchun holatda `__log` yuradi: { from, to, items: [{ v, t: { key: [id] | '*' } }] }.
// Unda qiymat yo'q, faqat qaysi versiyada qaysi qator o'zgargani.

import { mergeStates, ROW_LISTS, Row, State, Tombstone } from './stateMerge'

export type Touched = Record<string, any[] | '*'>
export interface ChangeLog { from: number; to: number; items: { v: number; t: Touched }[] }

const LOG_MAX_ITEMS = 500
const LOG_MAX_IDS = 3000
const LOG_BIG_SAVE = 1000

const isObj = (v: any): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: any): number => { const n = Number(v); return isFinite(n) ? n : 0 }
const arr = (v: any): any[] => (Array.isArray(v) ? v : [])
const has = (o: any, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** Kalitlar tartibi va `undefined` ahamiyatsiz tenglik */
export function same(a: any, b: any): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  for (const k of Object.keys(a)) if (!same(a[k], b[k])) return false
  for (const k of Object.keys(b)) if (b[k] !== undefined && a[k] === undefined) return false
  return true
}

/** Hamma qatorida takrorlanmas id bor ro'yxat */
export function isRows(v: any): v is Row[] {
  if (!Array.isArray(v)) return false
  const ids = new Set<any>()
  for (const r of v) {
    if (!isObj(r) || r.id === undefined || ids.has(r.id)) return false
    ids.add(r.id)
  }
  return true
}

const patchObj = (o: Row, f: any, x: any): Row => {
  const out = { ...o, ...(isObj(f) ? f : {}) }
  for (const k of arr(x)) delete out[k]
  return out
}

function patchRow(key: string, row: Row, s: any): Row {
  let out = row
  for (const { list, sum } of ROW_LISTS[key] || []) {
    const c = s.l?.[list]
    if (!c) continue
    // Yig'indi FARQ bilan suriladi: ikki xodim bir qarzga to'lov yozsa ikkalasi ham hisobga olinadi,
    // qayta yuborilgan to'lov esa ikki marta sanalmaydi
    const items = new Map<any, any>(arr(row[list]).map(p => [p?.id, p]))
    let delta = 0
    for (const id of arr(c.del)) if (items.has(id)) { delta -= num(items.get(id).amount); items.delete(id) }
    for (const p of arr(c.up)) if (isObj(p)) { delta += num(p.amount) - num(items.get(p.id)?.amount); items.set(p.id, p) }
    out = { ...out, [list]: [...items.values()], [sum]: num(row[sum]) + delta }
  }
  return patchObj(out, s.f, s.x)
}

const validKey = (k: any): k is string => typeof k === 'string' && /^[a-z][a-z0-9_]*$/.test(k)

/** O'zgarishlarni holatga qo'llaydi. Holat obyektining o'zi o'zgarmaydi, tegilmagan qatorlar ham o'sha obyekt bo'lib qoladi. */
export function applyChanges(state: State, changes: any, tombstones: Tombstone[] = []): State {
  const out: State = { ...state }
  for (const c of arr(changes)) {
    if (!isObj(c) || !validKey(c.key)) continue
    const key = c.key
    const cur = has(out, key) ? out[key] : undefined
    if (has(c, 'val')) {
      out[key] = Array.isArray(c.val) && Array.isArray(cur) ? mergeStates({ [key]: cur }, { [key]: c.val }, tombstones)[key] : c.val
    } else if (c.map) {
      out[key] = patchObj(isObj(cur) ? cur : {}, c.map.f, c.map.x)
    } else if (c.list) {
      const del = new Set(arr(c.list.del)), kept = arr(cur).filter(v => !del.has(v))
      out[key] = [...kept, ...arr(c.list.add).filter(v => !kept.includes(v))]
    } else {
      const del = new Set(arr(c.del)), sets = new Map(arr(c.set).map(s => [s?.id, s])), ups = new Map(arr(c.up).filter(r => isObj(r) && r.id !== undefined).map(r => [r.id, r]))
      const rows: any[] = []
      for (const r of arr(cur)) {
        if (del.has(r?.id)) continue
        const s = sets.get(r?.id), u = ups.get(r?.id)
        if (u) ups.delete(r.id)
        rows.push(u ? { ...r, ...u } : s ? patchRow(key, r, s) : r)
      }
      // Boshqa xodim o'chirgan qatorga tegishli `set` tashlab yuboriladi: o'chirilgan yozuv qayta tirilmaydi
      out[key] = [...rows, ...ups.values()]
    }
  }
  return out
}

/** Clientning o'chirishlari — eski sahifalar (PUT) ham qayta tiriltirmasligi uchun tombstone bo'ladi */
export const tombstonesOf = (changes: any, now = Date.now()): Tombstone[] =>
  arr(changes).flatMap(c => (isObj(c) && validKey(c.key) ? arr(c.del).map(id => ({ key: c.key, id, at: now })) : []))

export function touchedBy(changes: any): Touched {
  const t: Touched = {}
  for (const c of arr(changes)) {
    if (!isObj(c) || !validKey(c.key)) continue
    t[c.key] = c.map || c.list || has(c, 'val') ? '*' : [...arr(c.up).map(r => r?.id), ...arr(c.set).map(s => s?.id), ...arr(c.del)]
  }
  return t
}

/** Ikki holat orasida o'zgargan qatorlar */
export function touchedBetween(oldS: State, newS: State): Touched {
  const t: Touched = {}
  for (const key of new Set([...Object.keys(oldS), ...Object.keys(newS)])) {
    if (key.startsWith('__')) continue
    const a = oldS[key], b = newS[key]
    if (a === b) continue
    if (!isRows(a) || !isRows(b)) { if (!same(a, b)) t[key] = '*'; continue }
    const old = new Map(a.map(r => [r.id, r])), ids: any[] = []
    for (const r of b) { if (!same(old.get(r.id), r)) ids.push(r.id); old.delete(r.id) }
    ids.push(...old.keys())
    if (ids.length) t[key] = ids
  }
  return t
}

const idCount = (t: Touched) => Object.values(t).reduce((s, v) => s + (v === '*' ? 1 : v.length), 0)

/** Jurnalga yangi versiya. Juda katta saqlash (import, tiklash) jurnalni noldan boshlaydi — boshqalar to'liq yuklab oladi. */
export function pushLog(log: any, prevVersion: number, version: number, t: Touched): ChangeLog {
  if (idCount(t) > LOG_BIG_SAVE) return { from: version, to: version, items: [] }
  // `to` mos kelmasa orada jurnalsiz yozilgan (masalan dastur eski versiyaga qaytarilgan) — noldan boshlanadi
  const cur: ChangeLog = isObj(log) && Array.isArray(log.items) && log.to === prevVersion ? (log as any) : { from: prevVersion, to: prevVersion, items: [] }
  let from = cur.from
  const items = Object.keys(t).length ? [...cur.items, { v: version, t }] : [...cur.items]
  let total = items.reduce((s, i) => s + idCount(i.t), 0)
  while (items.length > LOG_MAX_ITEMS || total > LOG_MAX_IDS) { const d = items.shift()!; total -= idCount(d.t); from = d.v }
  return { from, to: version, items }
}

/** `base` versiyadan keyin o'zgarganlar; jurnal u yergacha yetmasa — null (client to'liq yuklab oladi) */
export function touchedSince(log: any, base: number, current: number): Touched | null {
  if (base === current) return {}
  if (!base || base > current || !isObj(log) || !Array.isArray(log.items) || log.to !== current || base < log.from) return null
  const t: Touched = {}
  for (const i of (log as ChangeLog).items) if (i.v > base) mergeInto(t, i.t)
  return t
}

export function mergeInto(t: Touched, more: Touched): Touched {
  for (const [k, v] of Object.entries(more)) t[k] = v === '*' || t[k] === '*' ? '*' : [...new Set([...((t[k] as any[]) || []), ...v])]
  return t
}

export interface Delta { rows: Record<string, { up: Row[]; del: any[] }>; vals: Record<string, any> }

/** Clientga javob: tegilgan qatorlarning HAQIQIY (serverdagi) holati. Client yuborgan yangi qator aynan o'zi saqlangan bo'lsa qaytarilmaydi. */
export function deltaOf(next: State, t: Touched, changes: any = []): Delta {
  const sent = new Map<string, Map<any, Row>>()
  for (const c of arr(changes)) if (isObj(c) && Array.isArray(c.up)) sent.set(c.key, new Map(c.up.map((r: any) => [r?.id, r])))
  const d: Delta = { rows: {}, vals: {} }
  for (const [key, ids] of Object.entries(t)) {
    const cur = next[key]
    if (ids === '*' || !isRows(cur)) { if (cur !== undefined) d.vals[key] = cur; continue }
    const byId = new Map(cur.map(r => [r.id, r])), up: Row[] = [], del: any[] = []
    for (const id of ids) {
      const r = byId.get(id), mine = sent.get(key)?.get(id)
      if (!r) del.push(id)
      else if (!mine || !same(mine, r)) up.push(r)
    }
    if (up.length || del.length) d.rows[key] = { up, del }
  }
  return d
}
