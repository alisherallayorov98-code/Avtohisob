// Har xodimga faqat o'ziga keragi — YAGONA manba (sof mantiq). Serverdan chiqishda yashiradi, yozishda himoya qiladi.
//
//   hammaga (rahbardan boshqa): oylik, zavodga to'lov va haydovchi puli bormaydi; xodimlarning faqat ismi va lavozimi boradi.
//   sotuvchi/kassir: yukning ZAVOD (olish) narxi bormaydi — foydani hisoblab bo'lmasin.
//   omborchi: kassa, bank va Click puli bormaydi. Sotuvdan o'zi yaratilgan pul yozuvining faqat bog'lanishi boradi
//     (summasiz) — sotuvni tuzatsa yoki o'chirsa, puli ham to'g'ri o'zgarishi uchun.
// Omborchi zavod narxini o'zi yozadi va sotuv qiladi, shuning uchun yuk narxi, qarz va avans unga ko'rinadi.
// Sahifa ruxsatlari frontend/src/modules/sement/menu.ts'da. Sahifa yangi ma'lumot ishlatsa — shu yerni ham tekshiring.

import { Delta } from './statePatch'
import { Row, State } from './stateMerge'

const HIDDEN_ALL = ['salary_payments', 'supplier_payments', 'driver_trips', 'driver_tariffs']
const MONEY = ['income_rows', 'expense_rows', 'bank_income_rows', 'bank_expense_rows', 'bank_pending_rows', 'click_income_rows', 'click_expense_rows']
const CHANNEL = ['cash_rows', 'bank_rows', 'click_rows']
const OPENING = ['cash_opening', 'bank_opening', 'click_opening']

const pick = (r: Row, keys: string[]): Row => Object.fromEntries(keys.filter(k => r[k] !== undefined).map(k => [k, r[k]]))
type Mask = (r: Row) => Row | null

const isAdmin = (role: string) => role === 'admin'
const isStore = (role: string) => role === 'omborchi'

export const hiddenColls = (role: string): string[] => (isAdmin(role) ? [] : isStore(role) ? [...HIDDEN_ALL, ...MONEY] : HIDDEN_ALL)

function maskOf(role: string, key: string): Mask | null {
  if (isAdmin(role)) return null
  if (key === 'workers') return r => pick(r, ['id', 'name', 'role', 'warehouseId', 'position', 'hasPassword', 'linkCode'])
  if (isStore(role)) return CHANNEL.includes(key) ? r => (r.auto ? pick(r, ['id', 'auto', 'sourceType', 'sourceId']) : null) : null
  return key === 'recv_rows' ? r => { const { pricePerTon: _p, ...rest } = r; return rest } : null
}

const maskRows = (rows: any, m: Mask) => (Array.isArray(rows) ? rows.map(m).filter(Boolean) : rows)

/** Xodimga ko'rinadigan holat */
export function viewFor(role: string, state: State): State {
  if (isAdmin(role)) return state
  const hidden = new Set(hiddenColls(role)), out: State = {}
  for (const [k, v] of Object.entries(state)) {
    if (hidden.has(k)) { out[k] = Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : v; continue }
    if (isStore(role) && OPENING.includes(k)) { out[k] = { date: '', amount: 0 }; continue }
    const m = maskOf(role, k)
    out[k] = m ? maskRows(v, m) : v
  }
  return out
}

/** Saqlash/yangilik javobi — xuddi shu qoidalar bilan */
export function viewDelta(role: string, d: Delta): Delta {
  if (isAdmin(role)) return d
  const hidden = new Set(hiddenColls(role)), rows: Delta['rows'] = {}
  for (const [k, c] of Object.entries(d.rows)) {
    if (hidden.has(k)) continue
    const m = maskOf(role, k), up = m ? maskRows(c.up, m) : c.up
    if (up.length || c.del.length) rows[k] = { up, del: c.del }
  }
  return { rows, vals: viewFor(role, d.vals) }
}

/** Ko'rmaydigan narsasini o'zgartirolmaydi: PATCH uchun keraksiz o'zgarishlar tashlab yuboriladi */
export function allowedChanges(role: string, changes: any[]): any[] {
  if (isAdmin(role)) return changes
  const hidden = new Set(hiddenColls(role))
  return changes.filter(c => !hidden.has(c?.key))
}

/**
 * Yozishdan oldingi oxirgi himoya (PATCH ham, eski PUT ham): brauzerda bo'lmagan ma'lumot "o'chirilgan" deb hisoblanmaydi.
 * Yashirin qator va maydonlar serverdagi holicha qoladi.
 */
export function protect(role: string, old: State, next: State): State {
  if (isAdmin(role)) return next
  const out = { ...next }
  for (const k of hiddenColls(role)) if (old[k] !== undefined) out[k] = old[k]; else delete out[k]
  for (const k of [...CHANNEL, 'recv_rows']) {
    const m = maskOf(role, k)
    if (!m || !Array.isArray(old[k]) || !Array.isArray(out[k])) continue
    const oldById = new Map<any, Row>(old[k].map((r: Row) => [r.id, r])), here = new Set(out[k].map((r: Row) => r.id))
    const kept = out[k].map((r: Row) => {
      const o = oldById.get(r.id)
      if (!o || o === r) return r
      const seen = m(o)
      if (!seen) return o
      let fixed: Row | null = null
      for (const f of Object.keys(o)) if (!(f in seen) && (r[f] === undefined || k === 'recv_rows') && r[f] !== o[f]) (fixed ||= { ...r })[f] = o[f]
      return fixed || r
    })
    // Ko'ra olmaydigan turdagi yangi yozuvni qo'sha ham olmaydi (omborchi kassaga qo'lda pul yozolmaydi)
    const mine = kept.filter((r: Row) => oldById.has(r.id) || m(r))
    const lost = old[k].filter((r: Row) => !here.has(r.id) && !m(r))
    out[k] = lost.length ? [...mine, ...lost] : mine
  }
  return out
}
