// PUT /state qoidalari — SEMENT dasturidan ko'chirilgan, sof funksiya (DB'siz, testlanadi).
// Client butun holatni yuboradi; server versiya to'qnashuvini birlashtiradi, xavfsizlik
// qoidalarini (admin-only bo'limlar, xodimlar, xizmat kalitlari, bot maydonlari) qo'llaydi.

import { mergeStates, mergeTombstones, recomputeWorkerPaid, State } from './stateMerge'
import { applyChanges, tombstonesOf } from './statePatch'
import { isWeakPassword } from './password'

// Faqat ADMIN o'zgartira oladigan bo'limlar
export const ADMIN_ONLY_KEYS = [
  'workers', 'app_settings', 'warehouses',
  'cash_opening', 'bank_opening', 'click_opening', 'cement_opening',
]

export const isHashed = (p: any): boolean => typeof p === 'string' && p.startsWith('$2')

// Parol (hash) clientga chiqmaydi, faqat "parol qo'yilganmi" belgisi boradi
export function stripPasswords(state: State): State {
  if (!state || !Array.isArray(state.workers)) return state
  return { ...state, workers: state.workers.map(({ password, ...w }: any) => ({ ...w, hasPassword: isHashed(password) })) }
}

// Client qatorida qiymat bo'sh bo'lsa, serverdagi to'ldirilgan qiymat saqlanadi
function preserveServerFields(clientArr: any, serverArr: any, fields: string[]): any {
  if (!Array.isArray(clientArr) || !Array.isArray(serverArr)) return clientArr
  const byId = new Map(serverArr.map((r: any) => [r.id, r]))
  const empty = (v: any) => v === undefined || v === null || v === ''
  return clientArr.map((r: any) => {
    const srv: any = byId.get(r.id)
    if (!srv) return r
    let patch: any = null
    for (const f of fields) if (empty(r[f]) && !empty(srv[f])) (patch ||= {})[f] = srv[f]
    return patch ? { ...r, ...patch } : r
  })
}

export type PutResult =
  | { ok: false; status: number; error: string; reload?: boolean }
  | { ok: true; next: State; merged: boolean }

export async function computePut(args: {
  oldState: State
  currentVersion: number
  body: any
  role: string
  hash: (plain: string) => Promise<string>
}): Promise<PutResult> {
  const { oldState, currentVersion, role, hash } = args
  let body = args.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: "Holat obyekt ko'rinishida bo'lishi kerak" }
  }
  body = { ...body }
  const oldWorkers: any[] = Array.isArray(oldState.workers) ? oldState.workers : []

  const baseVersion = Number(body.__baseVersion || 0)
  // Ombor sanashini faqat admin o'chiradi
  const deleted = role !== 'admin' && Array.isArray(body.__deleted) ? body.__deleted.filter((t: any) => t?.key !== 'count_rows') : body.__deleted
  const tombstones = mergeTombstones(oldState.__deleted, deleted)
  delete body.__baseVersion
  delete body.__updatedAt

  // Tozalashdan keyingi eski (stale) saqlashni rad etish
  const wipedAt = Number(oldState.__wipedAt || 0)
  if (wipedAt && baseVersion && baseVersion < wipedAt) {
    return { ok: false, status: 409, reload: true, error: 'Baza yangilangan (tozalangan). Sahifani yangilang.' }
  }

  let merged = false
  if (baseVersion > 0 && currentVersion > 0 && baseVersion !== currentVersion) {
    body = mergeStates(oldState, body, tombstones)
    merged = true
  }

  // Xodimlarni tasodifan yo'q qilishdan himoya
  if (!Array.isArray(body.workers) && oldWorkers.length) body.workers = oldWorkers

  // Clientda umuman yo'q bo'lim (sahifasi eski versiyada ochiq qolgan xodim) — o'chirish emas, eskisi qoladi
  for (const [k, v] of Object.entries(oldState)) if (body[k] === undefined) body[k] = v

  // Ichki (xizmat) kalitlari (`__...`) faqat serverdan
  for (const k of Object.keys(body)) if (k.startsWith('__')) delete body[k]
  for (const [k, v] of Object.entries(oldState)) if (k.startsWith('__')) body[k] = v
  if (tombstones.length) body.__deleted = tombstones
  else delete body.__deleted

  // Tiket usedTonna — faqat server yangilaydi
  if (Array.isArray(body.tickets) && Array.isArray(oldState.tickets)) {
    const usedById = new Map(oldState.tickets.map((t: any) => [t.id, t.usedTonna]))
    body.tickets = body.tickets.map((t: any) => (usedById.has(t.id) ? { ...t, usedTonna: usedById.get(t.id) } : t))
  }

  // Server yozgan maydonlar (telegramChatId, joylashuv) o'chib ketmasin
  body.customers = preserveServerFields(body.customers, oldState.customers, ['telegramChatId', 'lat', 'lon'])
  body.drivers = preserveServerFields(body.drivers, oldState.drivers, ['telegramChatId'])
  body.workers = preserveServerFields(body.workers, oldState.workers, ['telegramChatId'])

  if (role !== 'admin') {
    // Admin bo'lmaganlar config/xodim/ochilish bo'limlariga tegolmaydi
    for (const k of ADMIN_ONLY_KEYS) {
      if (oldState[k] !== undefined) body[k] = oldState[k]
      else delete body[k]
    }
    // Ombor sanash: xodim faqat YANGI sanash qo'shadi. Yozilganini o'zgartirolmaydi, qoldiqni to'g'rilay olmaydi
    if (Array.isArray(body.count_rows)) {
      const old: any[] = Array.isArray(oldState.count_rows) ? oldState.count_rows : []
      const ids = new Set(old.map((r: any) => r?.id))
      const fresh = body.count_rows.filter((r: any) => r && r.id !== undefined && !ids.has(r.id))
      body.count_rows = [...old, ...fresh.map((r: any) => ({ ...r, fixTons: null, fixAt: null, fixBy: '' }))]
    }
  } else if (Array.isArray(body.workers)) {
    // Admin: GET parolni olib tashlagani uchun eski hash saqlanadi; yangi ochiq parol hash qilinadi
    const oldById = new Map(oldWorkers.map((w: any) => [w.id, w]))
    const workers: any[] = []
    for (const w of body.workers) {
      const nw = { ...w }
      delete nw.hasPassword
      // Juda oson parol (1234, ism) qabul qilinmaydi: eskisi qoladi, yangi xodim esa parolsiz — kira olmaydi
      if (nw.password && !isHashed(nw.password) && isWeakPassword(nw.password, nw.name)) delete nw.password
      if (!nw.password) {
        const prev: any = oldById.get(nw.id)
        if (prev && prev.password) nw.password = prev.password
      } else if (!isHashed(nw.password)) {
        nw.password = await hash(nw.password)
      }
      workers.push(nw)
    }
    body.workers = workers
  }
  return { ok: true, next: body, merged }
}

/** PATCH: o'zgarishlar eng oxirgi holatga qo'llanadi, keyin PUT bilan bir xil qoidalardan o'tadi. */
export async function patchNext(oldState: State, base: number, changes: any[], role: string, hash: (p: string) => Promise<string>): Promise<PutResult> {
  const deleted = tombstonesOf(changes)
  const body = { ...applyChanges(oldState, changes, deleted), __baseVersion: base, __deleted: deleted }
  // currentVersion = base: o'zgarishlar allaqachon oxirgi holat ustida, yana birlashtirish kerak emas
  const r = await computePut({ oldState, currentVersion: base, body, role, hash })
  if (!r.ok || !changes.some(c => c?.key === 'salary_payments')) return r
  return { ...r, next: recomputeWorkerPaid(r.next) }
}
