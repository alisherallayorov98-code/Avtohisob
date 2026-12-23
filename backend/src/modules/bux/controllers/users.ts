// Buxgalteriya — xodimlar (faqat admin): yaratish, tahrirlash, parol, faolsizlantirish.

import { Response, NextFunction } from 'express'
import bcrypt from 'bcrypt'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BUX_ROLES } from '../lib/buxPermissions'
import { normalizeLogin } from './auth'
import { groupIds } from './companies'

const SELECT = { id: true, email: true, fullName: true, role: true, isActive: true, createdAt: true }
const hash = (p: string) => bcrypt.hash(p, parseInt(process.env.BCRYPT_ROUNDS || '12'))
const validRole = (r: unknown) => (BUX_ROLES as readonly string[]).includes(String(r))

export async function listUsers(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const users = await (prisma as any).buxUser.findMany({ where: { orgId: req.buxUser!.orgId, isMirror: false }, select: SELECT, orderBy: { createdAt: 'asc' } })
    res.json({ success: true, data: users })
  } catch (err) { next(err) }
}

export async function createUser(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const { email, password, fullName, role } = req.body || {}
    if (!email || !password || !fullName) { res.status(400).json({ success: false, error: 'Login, parol va ism talab qilinadi' }); return }
    if (String(password).length < 6) { res.status(400).json({ success: false, error: "Parol kamida 6 belgi bo'lishi kerak" }); return }
    if (role && !validRole(role)) { res.status(400).json({ success: false, error: "Rol noto'g'ri" }); return }
    const login = normalizeLogin(email)
    if (await (prisma as any).buxUser.findFirst({ where: { email: login, orgId: { in: await groupIds(homeOrgId) } } })) {
      res.status(409).json({ success: false, error: "Bu login allaqachon ro'yxatdan o'tgan" }); return
    }
    const user = await (prisma as any).buxUser.create({
      data: { email: login, passwordHash: await hash(String(password)), fullName: String(fullName).trim(), role: role || 'accountant', orgId },
      select: SELECT,
    })
    res.status(201).json({ success: true, data: user, message: "Xodim qo'shildi" })
  } catch (err) { next(err) }
}

export async function updateUser(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, id: callerId } = req.buxUser!
    const existing = await (prisma as any).buxUser.findUnique({ where: { id: req.params.id } })
    if (!existing || existing.orgId !== orgId || existing.isMirror) { res.status(404).json({ success: false, error: 'Xodim topilmadi' }); return }
    const { fullName, role, isActive, password } = req.body || {}
    const data: any = {}
    if (fullName !== undefined) data.fullName = String(fullName).trim()
    if (role !== undefined) {
      if (!validRole(role)) { res.status(400).json({ success: false, error: "Rol noto'g'ri" }); return }
      data.role = role
    }
    if (isActive !== undefined) {
      if (existing.id === callerId && !isActive) { res.status(400).json({ success: false, error: "O'zingizni faolsizlantira olmaysiz" }); return }
      data.isActive = Boolean(isActive)
    }
    if (password) {
      if (String(password).length < 6) { res.status(400).json({ success: false, error: "Parol kamida 6 belgi bo'lishi kerak" }); return }
      data.passwordHash = await hash(String(password))
    }
    const user = await (prisma as any).buxUser.update({ where: { id: existing.id }, data, select: SELECT })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
}
