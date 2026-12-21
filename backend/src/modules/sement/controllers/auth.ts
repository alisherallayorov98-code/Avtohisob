import { Response } from 'express'
import bcrypt from 'bcrypt'
import { SementRequest, signSementToken } from '../middleware/sementAuth'
import { getAccount } from '../store'
import { sanitizeSlug } from '../lib/emptyState'

const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8nWk8Zs5d0yQ8mYV0y5mJ8oQ2l0S2a'

// POST /auth/login { account, name, password }
export async function login(req: SementRequest, res: Response): Promise<void> {
  const { name, password } = req.body || {}
  const account = sanitizeSlug(req.body?.account)
  if (!account || !name || !password) { res.status(400).json({ ok: false, error: 'Tashkilot, ism va parol kiritilishi shart' }); return }
  if (String(name).length > 100 || String(password).length > 200) { res.status(400).json({ ok: false, error: "Kiritilgan ma'lumot juda uzun" }); return }

  const acc = await getAccount(account)
  const workers: any[] = acc && Array.isArray(acc.state.workers) ? acc.state.workers : []
  const w = workers.find(x => String(x.name).toLowerCase() === String(name).toLowerCase())
  // Vaqt farqi bilan "bunday tashkilot/xodim bor" ni bildirmaslik uchun har doim bcrypt ishlaydi
  const ok = await bcrypt.compare(String(password), w && typeof w.password === 'string' && w.password.startsWith('$2') ? w.password : DUMMY_HASH)
  if (!acc || !w || !ok) { res.status(401).json({ ok: false, error: "Ism yoki parol noto'g'ri" }); return }
  if (acc.disabled) {
    res.status(403).json({ ok: false, error: "Tashkilot vaqtincha to'xtatilgan. Xizmat ko'rsatuvchi bilan bog'laning." })
    return
  }
  const user = { id: w.id, name: w.name, role: w.role || 'sotuvchi', warehouseId: w.warehouseId || null }
  res.json({ ok: true, token: signSementToken({ ...user, account }), user })
}

// GET /auth/me
export function me(req: SementRequest, res: Response): void {
  const u = req.sementUser!
  res.json({ ok: true, user: { id: u.sub, name: u.name, role: u.role } })
}
