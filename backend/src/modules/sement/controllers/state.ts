import { Response } from 'express'
import bcrypt from 'bcrypt'
import { SementRequest } from '../middleware/sementAuth'
import { getAccount, mutateState, readAudit } from '../store'
import { computePut, patchNext, stripPasswords } from '../lib/statePut'
import { deltaOf, mergeInto, touchedBy, touchedSince } from '../lib/statePatch'
import { analyze, hidePasswords } from '../lib/audit'

const hash = (p: string) => bcrypt.hash(String(p), 10)

// GET /state
export async function getState(req: SementRequest, res: Response): Promise<void> {
  const acc = await getAccount(req.sementUser!.account)
  if (!acc) { res.status(404).json({ ok: false, error: 'Tashkilot topilmadi' }); return }
  if (acc.disabled) { res.status(403).json({ ok: false, error: "Tashkilot vaqtincha to'xtatilgan" }); return }
  const { __deleted, __log, ...rest } = acc.state
  res.json({ ...stripPasswords(rest), __updatedAt: acc.version })
}

// PUT /state
export async function putState(req: SementRequest, res: Response): Promise<void> {
  const user = req.sementUser!
  const out = await mutateState<{ merged: boolean }>(user.account, async (row) => {
    if (row.disabled) return { abort: { status: 403, error: "Tashkilot vaqtincha to'xtatilgan" } as any }
    const r = await computePut({ oldState: row.state, currentVersion: row.version, body: req.body, role: user.role, hash })
    if (!r.ok) return { abort: r as any }
    return { next: r.next, extra: { merged: r.merged }, auditUser: { sub: user.sub, name: user.name, role: user.role } }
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
  const changes = req.body?.changes
  if (!Array.isArray(changes)) { res.status(400).json({ ok: false, error: "O'zgarishlar ro'yxati kerak" }); return }

  let current: { version: number; next: any; prev: number; log: any }
  if (!changes.length) {
    const acc = await getAccount(user.account)
    if (!acc) { res.status(404).json({ ok: false, error: 'Tashkilot topilmadi' }); return }
    if (acc.disabled) { res.status(403).json({ ok: false, error: "Tashkilot vaqtincha to'xtatilgan" }); return }
    const wipedAt = Number(acc.state.__wipedAt || 0)
    if (wipedAt && base && base < wipedAt) { res.status(409).json({ ok: false, reload: true, error: 'Baza yangilangan (tozalangan). Sahifani yangilang.' }); return }
    current = { version: acc.version, next: acc.state, prev: acc.version, log: acc.state.__log }
  } else {
    const out = await mutateState<{ prev: number; log: any }>(user.account, async (row) => {
      if (row.disabled) return { abort: { status: 403, error: "Tashkilot vaqtincha to'xtatilgan" } as any }
      const r = await patchNext(row.state, base, changes, user.role, hash)
      if (!r.ok) return { abort: r as any }
      return { next: r.next, extra: { prev: row.version, log: row.state.__log }, auditUser: { sub: user.sub, name: user.name, role: user.role } }
    })
    if (!out) { res.status(404).json({ ok: false, error: 'Tashkilot topilmadi' }); return }
    if ('abort' in out) {
      const a: any = out.abort
      res.status(a.status || 400).json({ ok: false, error: a.error, ...(a.reload ? { reload: true } : {}) })
      return
    }
    current = { version: out.version, next: out.next, ...out.extra }
  }
  const others = touchedSince(current.log, base, current.prev)
  if (!others) { res.json({ ok: true, updatedAt: current.version, full: true }); return }
  const t = mergeInto(others, touchedBy(changes))
  // Oylik to'lovi xodimning "to'langan" summasini ham o'zgartiradi
  if (t.salary_payments) mergeInto(t, { workers: '*' })
  res.json({ ok: true, updatedAt: current.version, ...deltaOf(stripPasswords(current.next), t, changes) })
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
