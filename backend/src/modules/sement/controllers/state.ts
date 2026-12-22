import { Response } from 'express'
import bcrypt from 'bcrypt'
import { SementRequest } from '../middleware/sementAuth'
import { getAccount, mutateState, readAudit } from '../store'
import { computePut, stripPasswords } from '../lib/statePut'
import { analyze, hidePasswords } from '../lib/audit'

const hash = (p: string) => bcrypt.hash(String(p), 10)

// GET /state
export async function getState(req: SementRequest, res: Response): Promise<void> {
  const acc = await getAccount(req.sementUser!.account)
  if (!acc) { res.status(404).json({ ok: false, error: 'Tashkilot topilmadi' }); return }
  if (acc.disabled) { res.status(403).json({ ok: false, error: "Tashkilot vaqtincha to'xtatilgan" }); return }
  const { __deleted, ...rest } = acc.state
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
