// Sement — alohida kirish (o'z JWT'i, `sement: true`) va AutoHisob super_admin (tashkilot ochish va h.k.).
// Sement tokenida asosiy dasturning `id`/`role` kalitlari ATAYLAB yo'q — AutoHisob endpointlari uni qabul qilmasin.

import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { prisma } from '../../../lib/prisma'

export interface SementUser { sub: number | string; name: string; role: string; account: string }
export interface SementRequest extends Request { sementUser?: SementUser; sementSa?: { id: string; name: string } }

const SEMENT_JWT_EXPIRES = '12h'

export function signSementToken(u: { id: number | string; name: string; role: string; account: string }): string {
  return jwt.sign({ sement: true, uid: u.id, name: u.name, srole: u.role, account: u.account }, process.env.JWT_SECRET!, { expiresIn: SEMENT_JWT_EXPIRES })
}

const bearer = (req: Request): string | null => {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null
}

export function requireSementAuth(req: SementRequest, res: Response, next: NextFunction): void {
  const token = bearer(req)
  if (!token) { res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' }); return }
  try {
    const d: any = jwt.verify(token, process.env.JWT_SECRET!)
    if (!d || d.sement !== true || !d.account) throw new Error('not sement')
    req.sementUser = { sub: d.uid, name: d.name, role: d.srole, account: d.account }
    next()
  } catch {
    res.status(401).json({ ok: false, error: 'Token yaroqsiz yoki muddati tugagan' })
  }
}

export function requireSementAdmin(req: SementRequest, res: Response, next: NextFunction): void {
  if (req.sementUser?.role !== 'admin') { res.status(403).json({ ok: false, error: "Bu amal uchun ruxsatingiz yo'q" }); return }
  next()
}

// Sayt egasi: asosiy AutoHisob'ning super_admin foydalanuvchisi (o'z tokeni bilan)
export async function requireSementSuperadmin(req: SementRequest, res: Response, next: NextFunction): Promise<void> {
  const token = bearer(req)
  if (!token) { res.status(401).json({ ok: false, error: 'Avtorizatsiya talab qilinadi' }); return }
  try {
    const d: any = jwt.verify(token, process.env.JWT_SECRET!)
    if (!d || d.sement === true || d.bux === true || d.savdo === true || d.role !== 'super_admin' || !d.id) throw new Error('not sa')
    const user = await (prisma as any).user.findUnique({ where: { id: d.id }, select: { id: true, email: true, fullName: true, role: true, isActive: true } })
    if (!user || !user.isActive || user.role !== 'super_admin') throw new Error('not sa')
    req.sementSa = { id: user.id, name: user.fullName || user.email }
    next()
  } catch {
    res.status(401).json({ ok: false, error: 'Faqat sayt egasi (super_admin) uchun' })
  }
}
