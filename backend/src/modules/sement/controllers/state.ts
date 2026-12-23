import { Response } from 'express'
import bcrypt from 'bcrypt'
import { promisify } from 'util'
import zlib from 'zlib'
import { SementRequest } from '../middleware/sementAuth'
import { deltaSince, ensureRows, getAccount, getFullState, getVersion, mutateState, readAudit } from '../store'
import { computePut, patchNext, stripPasswords } from '../lib/statePut'
import { Delta, deltaOf, mergeInto, touchedBy, touchedSince } from '../lib/statePatch'
import { allowedChanges, protect, viewDelta, viewFor } from '../lib/roleView'
import { analyze, hidePasswords } from '../lib/audit'

const gunzip = promisify<Buffer, zlib.ZlibOptions, Buffer>(zlib.gunzip as any)
const hash = (p: string) => bcrypt.hash(String(p), 10)

// Ichki kalitlar (`__...`) va parollar clientga chiqmaydi; `__wipedAt` ham kerak emas
const publicState = (state: any) => stripPasswords(Object.fromEntries(Object.entries(state).filter(([k]) => !k.startsWith('__'))))

// GET /state
export async function getState(req: SementRequest, res: Response): Promise<void> {
  let acc = await getFullState(req.sementUser!.account)
  if (acc && !acc.rowsAt && !acc.disabled) {
    await ensureRows(acc)
    acc = await getFullState(acc.slug)
  }
  if (!acc) { res.status(404).json({ ok: false, error: 'Tashkilot topilmadi' }); return }
  if (acc.disabled) { res.status(403).json({ ok: false, error: "Tashkilot vaqtincha to'xtatilgan" }); return }
  res.json({ ...viewFor(req.sementUser!.role, publicState(acc.state)), __updatedAt: acc.version })
}

// PUT /state
export async function putState(req: SementRequest, res: Response): Promise<void> {
  const user = req.sementUser!
  const out = await mutateState<{ merged: boolean }>(user.account, async (row) => {
    if (row.disabled) return { abort: { status: 403, error: "Tashkilot vaqtincha to'xtatilgan" } as any }
    const r = await computePut({ oldState: row.state, currentVersion: row.version, body: req.body, role: user.role, hash })
    if (!r.ok) return { abort: r as any }
    return { next: protect(user.role, row.state, r.next), extra: { merged: r.merged }, auditUser: { sub: user.sub, name: user.name, role: user.role } }
  })
  if (!out) { res.status(404).json({ ok: false, error: 'Tashkilot topilmadi' }); return }
  if ('abort' in out) {
    const a: any = out.abort
    res.status(a.status || 400).json({ ok: false, error: a.error, ...(a.reload ? { reload: true } : {}) })
    return
  }
  res.json({ ok: true, updatedAt: out.version, merged: out.extra.merged })
}

// PATCH /state { base, changes } — faqat o'zgargan yozuvlar. Javob: shu qatorlarning serverdagi holati va
// `base` versiyadan keyin boshqa xodimlar o'zgartirgan qatorlar. `changes` bo'sh bo'lsa faqat yangiliklar qaytadi.
export async function patchState(req: SementRequest, res: Response): Promise<void> {
  const user = req.sementUser!
  const base = Number(req.body?.base || 0)
  const asked = req.body?.changes
  const changes = Array.isArray(asked) ? allowedChanges(user.role, asked) : asked
  const show = (d: Delta) => viewDelta(user.role, publicDelta(d))
  if (!Array.isArray(changes)) { res.status(400).json({ ok: false, error: "O'zgarishlar ro'yxati kerak" }); return }

  const fail = (status: number, error: string, reload = false) => { res.status(status).json({ ok: false, error, ...(reload ? { reload } : {}) }) }
  if (!changes.length) {
    // Ochiq sahifa har necha soniyada so'raydi — yangilik bo'lmasa holat umuman o'qilmaydi
    const v = await getVersion(user.account)
    if (!v) return fail(404, 'Tashkilot topilmadi')
    if (v.disabled) return fail(403, "Tashkilot vaqtincha to'xtatilgan")
    if (base && v.version === base) { res.json({ ok: true, updatedAt: base }); return }
    const acc = (await getAccount(user.account))!
    if (base && base < Number(acc.state.__wipedAt || 0)) return fail(409, 'Baza yangilangan (tozalangan). Sahifani yangilang.', true)
    if (acc.rowsAt) {
      const d = (await deltaSince(user.account, base))!
      res.json({ ok: true, updatedAt: d.version, ...(d.delta ? show(d.delta) : { full: true }) })
      return
    }
    const t = touchedSince(acc.state.__log, base, acc.version)
    res.json({ ok: true, updatedAt: acc.version, ...(t ? show(deltaOf(acc.state, t)) : { full: true }) })
    return
  }

  const out = await mutateState<{ prev: number; log: any; rows: boolean }>(user.account, async (row) => {
    if (row.disabled) return { abort: { status: 403, error: "Tashkilot vaqtincha to'xtatilgan" } as any }
    const r = await patchNext(row.state, base, changes, user.role, hash)
    if (!r.ok) return { abort: r as any }
    return { next: protect(user.role, row.state, r.next), extra: { prev: row.version, log: row.state.__log, rows: !!row.rowsAt }, auditUser: { sub: user.sub, name: user.name, role: user.role } }
  }, { changes, since: base })
  if (!out) return fail(404, 'Tashkilot topilmadi')
  if ('abort' in out) { const a: any = out.abort; return fail(a.status || 400, a.error, !!a.reload) }

  const mine = touchedBy(changes)
  if (mine.salary_payments) mergeInto(mine, { workers: '*' }) // oylik to'lovi xodimning "to'langan" summasini ham o'zgartiradi
  const next = out.next
  if (out.extra.rows) {
    if (!out.delta) { res.json({ ok: true, updatedAt: out.version, full: true }); return }
    res.json({ ok: true, updatedAt: out.version, ...show(joinDelta(out.delta, deltaOf(next, mine, changes), mine)) })
    return
  }
  const others = touchedSince(out.extra.log, base, out.extra.prev)
  if (!others) { res.json({ ok: true, updatedAt: out.version, full: true }); return }
  res.json({ ok: true, updatedAt: out.version, ...show(deltaOf(next, mergeInto(others, mine), changes)) })
}

const publicDelta = (d: Delta): Delta => (d.vals.workers ? { ...d, vals: { ...d.vals, workers: stripPasswords({ workers: d.vals.workers }).workers } } : d)

/** Boshqalarning o'zgarishi + o'zim yuborganlarning haqiqiy holati. O'zimnikilar `own`dan olinadi (aynan saqlangani qaytarilmaydi). */
function joinDelta(others: Delta, own: Delta, mine: Record<string, any[] | '*'>): Delta {
  const d: Delta = { rows: { ...own.rows }, vals: { ...others.vals, ...own.vals } }
  for (const [k, c] of Object.entries(others.rows)) {
    if (mine[k] === '*') continue
    const skip = new Set(mine[k] || []), up = c.up.filter(r => !skip.has(r.id)), del = c.del.filter(id => !skip.has(id))
    if (up.length || del.length) d.rows[k] = { up: [...(own.rows[k]?.up || []), ...up], del: [...(own.rows[k]?.del || []), ...del] }
  }
  return d
}

// PUT /state/file — nusxa faylidan tiklash: siqilgan (gzip) butun holat, katta bazada ham sig'adi
export async function putStateFile(req: SementRequest, res: Response): Promise<void> {
  try {
    req.body = JSON.parse((await gunzip(req.body, { maxOutputLength: 400 * 1024 * 1024 })).toString('utf8'))
  } catch { res.status(400).json({ ok: false, error: "Fayl o'qilmadi yoki buzilgan" }); return }
  return putState(req, res)
}

// GET /audit  (faqat admin)
export async function listAudit(req: SementRequest, res: Response): Promise<void> {
  const limit = Math.min(Number(req.query.limit) || 1000, 5000)
  const entries = (await readAudit(req.sementUser!.account, limit)).map(hidePasswords).map(e => ({ ...e, flags: analyze(e) }))
  const suspiciousCount = entries.filter(e => e.flags.length).length
  res.json({ ok: true, total: entries.length, suspiciousCount, entries })
}

// GET /health
export function health(_req: SementRequest, res: Response): void {
  res.json({ ok: true, module: 'sement' })
}
