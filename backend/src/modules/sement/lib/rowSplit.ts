// Holat ⇄ yozuvlar jadvali (sement_rows) — sof mantiq.
// Ro'yxat bo'limlari jadvalda, qolgani (sozlama, xodimlar, ochilish qoldiqlari) `sement_accounts.state`da turadi.

import { isRows, same } from './statePatch'
import { State } from './stateMerge'

export const ROW_COLLS = [
  'cash_rows', 'bank_rows', 'click_rows', 'income_rows', 'expense_rows',
  'bank_income_rows', 'bank_expense_rows', 'bank_pending_rows', 'click_income_rows', 'click_expense_rows',
  'sales_rows', 'sold_rows', 'recv_rows', 'sklad_rows', 'count_rows',
  'debt_rows', 'advance_rows', 'supplier_payments', 'salary_payments',
  'tg_orders', 'daily_work_rows', 'driver_trips', 'tickets', 'birja_rows',
  'customers', 'suppliers', 'drivers',
] as const
const SET = new Set<string>(ROW_COLLS)
export const isRowColl = (k: string) => SET.has(k)

/** 5 va "5" boshqa-boshqa id */
export const ridOf = (id: any): string => JSON.stringify(id)

/** Bo'lim qatorlar jadvaliga tushadigan ko'rinishda emas bo'lsa (id yo'q yoki takror) — null: tashkilot eski usulda qoladi */
export function splitState(state: State): { rest: State; rows: { coll: string; rid: string; data: any }[] } | null {
  const rest: State = {}, rows: { coll: string; rid: string; data: any }[] = []
  for (const [k, v] of Object.entries(state)) {
    if (k === '__log') continue
    if (!isRowColl(k) || v === undefined || v === null) { rest[k] = v; continue }
    if (!isRows(v)) return null
    for (const r of v) rows.push({ coll: k, rid: ridOf(r.id), data: r })
  }
  return { rest, rows }
}

export function joinState(rest: State, rows: { coll: string; data: any }[]): State {
  const out: State = { ...rest }
  for (const c of ROW_COLLS) out[c] = []
  for (const r of rows) out[r.coll]?.push(r.data)
  return out
}

/** Ko'chirishdan oldingi va keyingi holat aynan bir xilmi: har yozuv, har maydon va tartib */
export function sameState(before: State, after: State): boolean {
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (k === '__log') continue
    const a = before[k] ?? (isRowColl(k) ? [] : undefined), b = after[k] ?? (isRowColl(k) ? [] : undefined)
    if (!same(a, b)) return false
  }
  return true
}

/** Nusxadan tiklashda id'siz yoki takror id'li qator ham yo'qolmasin — unga yangi id beriladi */
export function fixRowIds(state: State): State {
  const out = { ...state }
  for (const c of ROW_COLLS) {
    const v = out[c]
    if (v === undefined || isRows(v)) continue
    const seen = new Set<any>()
    out[c] = (Array.isArray(v) ? v : []).filter(r => r && typeof r === 'object' && !Array.isArray(r)).map((r: any, i: number) => {
      let id = r.id ?? `${c}-${i}`
      while (seen.has(id)) id = `${id}-${i}`
      seen.add(id)
      return id === r.id ? r : { ...r, id }
    })
  }
  return out
}
