import { Request, Response, NextFunction } from 'express'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { capabilitiesFor } from '../lib/buxPermissions'

/** Login: email yoki telefon — kichik harf / faqat raqam (savdo normalizeLogin bilan bir xil qoida) */
export function normalizeLogin(raw: string): string {
  const s = String(raw).trim()
  const d = s.replace(/\D/g, '')
  if (/^[+()\d\s-]{7,20}$/.test(s) && d.length >= 7 && d.length <= 15) return d.length === 9 ? '998' + d : d
  return s.toLowerCase()
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password } = req.body || {}
    if (!email || !password) { res.status(400).json({ success: false, error: 'Login va parol talab qilinadi' }); return }
    const candidates = await (prisma as any).buxUser.findMany({ where: { email: normalizeLogin(email), isActive: true, isMirror: false } })
    let user: any = null
    for (const c of candidates) if (await bcrypt.compare(password, c.passwordHash)) { user = c; break }
    if (!user) { res.status(401).json({ success: false, error: "Login yoki parol noto'g'ri" }); return }
    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.fullName, role: user.role, orgId: user.orgId, bux: true },
      process.env.JWT_SECRET!, { expiresIn: '10h' },
    )
    const { passwordHash: _, ...safe } = user
    res.json({ success: true, data: { token, user: { ...safe, capabilities: capabilitiesFor(user.role) } } })
  } catch (err) { next(err) }
}

export async function me(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const a = req.buxUser!
    const settings = await (prisma as any).buxSettings.findUnique({ where: { orgId: a.orgId }, select: { companyName: true } })
    res.json({
      success: true,
      data: { id: a.id, email: a.email, fullName: a.name, role: a.role, orgId: a.orgId, capabilities: capabilitiesFor(a.role), companyName: settings?.companyName ?? null },
    })
  } catch (err) { next(err) }
}
