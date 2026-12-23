// Buxgalteriya — alohida kirish (o'z JWT'i, bux: true) yoki asosiy AutoHisob admini
// (soya kirish, Savdo moduli bilan bir xil yondashuv). orgId har doim tokendan — tenant izolatsiya.

import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { prisma } from '../../../lib/prisma'
import { resolveOrgId } from '../../../lib/orgFilter'
import { can, BuxCapability } from '../lib/buxPermissions'

export interface BuxUserPayload {
  id: string
  email: string
  name: string
  role: string
  /** Joriy korxona — hamma so'rov shu bilan cheklanadi */
  orgId: string
  /** Kirish hisobi (asosiy korxona); qo'shimcha korxonalar shunga tegishli */
  homeOrgId: string
  bux: true
}

export interface BuxRequest extends Request {
  buxUser?: BuxUserPayload
}

function verifyBuxToken(token: string): BuxUserPayload | null {
  try {
    const d = jwt.verify(token, process.env.JWT_SECRET!) as any
    return d && d.bux === true ? d as BuxUserPayload : null
  } catch { return null }
}

async function verifyMainToken(token: string): Promise<BuxUserPayload | null> {
  try {
    const d = jwt.verify(token, process.env.JWT_SECRET!) as any
    if (!d || d.bux === true || d.savdo === true) return null
    if (d.role !== 'admin' && d.role !== 'super_admin') return null
    const user = await (prisma as any).user.findUnique({
      where: { id: d.id, isActive: true },
      select: { id: true, email: true, fullName: true, role: true, branchId: true },
    })
    if (!user) return null
    // Filialsiz admin har biri o'z alohida maydoniga ega (bir-birining ma'lumotini ko'rmaydi)
    const orgId = (await resolveOrgId(user)) ?? `bux-user-${user.id}`
    return { id: user.id, email: user.email, name: user.fullName || user.email, role: 'admin', orgId, homeOrgId: orgId, bux: true }
  } catch { return null }
}

export function requireBuxAuth(req: BuxRequest, res: Response, next: NextFunction): void {
  const h = req.headers.authorization
  if (!h?.startsWith('Bearer ')) { res.status(401).json({ success: false, error: 'Token talab qilinadi' }); return }
  const token = h.split(' ')[1]
  const own = verifyBuxToken(token)
  const user = own ? Promise.resolve<BuxUserPayload | null>({ ...own, homeOrgId: own.orgId }) : verifyMainToken(token)
  user.then(async p => {
    if (!p) { res.status(401).json({ success: false, error: "Token noto'g'ri yoki muddati o'tgan" }); return }
    // Tanlangan korxona: faqat shu hisobniki bo'lsa. Topilmasa asosiy korxonaga JIMGINA o'tilmaydi — yozuv boshqa korxonaga tushmasin
    const company = String(req.headers['x-bux-company'] || '')
    if (company && company !== p.homeOrgId) {
      const c = await (prisma as any).buxCompany.findFirst({ where: { id: company, ownerOrgId: p.homeOrgId }, select: { id: true } })
      if (!c) { res.status(403).json({ success: false, code: 'COMPANY_NOT_FOUND', error: 'Tanlangan korxona topilmadi — sahifani yangilang' }); return }
      p.orgId = c.id
    }
    req.buxUser = p
    next()
  }).catch(() => res.status(401).json({ success: false, error: 'Token tekshirishda xato' }))
}

export function requireBuxPermission(cap: BuxCapability) {
  return (req: BuxRequest, res: Response, next: NextFunction): void => {
    if (!req.buxUser) { res.status(401).json({ success: false, error: 'Autentifikatsiya talab qilinadi' }); return }
    if (!can(req.buxUser.role, cap)) { res.status(403).json({ success: false, error: "Bu bo'lim uchun ruxsatingiz yo'q" }); return }
    next()
  }
}
