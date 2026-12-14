import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { paginate, paginatedResponse } from '../../../types'
import { can } from '../lib/savdoPermissions'


const LEGAL_TEXT = ['stir', 'bankAccount', 'bankName', 'mfo', 'director', 'contractNumber'] as const

/** Yuridik rekvizitlar: faqat berilgan maydonlar (bo'sh qator -> null). */
function legalFields(body: any, role?: string): Record<string, any> {
  const out: Record<string, any> = {}
  // Qarz limiti — faqat menejer/admin (kassir o'zi limitni ko'tarib qo'ymasin)
  if (body.creditLimit !== undefined && can(role, 'sales.priceOverride')) {
    const n = body.creditLimit === null || body.creditLimit === '' ? null : Number(body.creditLimit)
    out.creditLimit = n !== null && Number.isFinite(n) && n > 0 ? Math.min(n, 1e12) : null
  }
  if (body.isLegal !== undefined) out.isLegal = Boolean(body.isLegal)
  for (const k of LEGAL_TEXT) {
    if (body[k] !== undefined) out[k] = body[k] ? String(body[k]).trim() || null : null
  }
  if (body.contractDate !== undefined) {
    const d = body.contractDate ? new Date(body.contractDate) : null
    out.contractDate = d && !isNaN(d.getTime()) ? d : null
  }
  return out
}

export async function listCustomers(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const q = req.query as Record<string, string>
    const { page, limit, skip } = paginate(req.query)

    const where: any = { orgId }
    if (q.search) {
      where.OR = [
        { name: { contains: q.search.trim(), mode: 'insensitive' } },
        { phone: { contains: q.search.trim(), mode: 'insensitive' } },
      ]
    }

    const [total, customers] = await Promise.all([
      (prisma as any).savdoCustomer.count({ where }),
      (prisma as any).savdoCustomer.findMany({
        where, skip, take: limit,
        orderBy: { name: 'asc' },
      }),
    ])
    res.json(paginatedResponse(customers, total, page, limit))
  } catch (err) { next(err) }
}

// Dropdown/tanlov uchun yengil ro'yxat — sahifalanmagan.
export async function listCustomerOptions(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const customers = await (prisma as any).savdoCustomer.findMany({
      where: { orgId, isActive: true },
      select: { id: true, name: true, phone: true, priceTier: true, isLegal: true, creditLimit: true },
      orderBy: { name: 'asc' },
      take: 1000,
    })
    res.json({ success: true, data: customers })
  } catch (err) { next(err) }
}

export async function createCustomer(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const { name, phone, address, priceTier } = req.body

    if (!name || !String(name).trim()) {
      res.status(400).json({ success: false, error: 'name talab qilinadi' })
      return
    }
    if (priceTier && priceTier !== 'retail' && priceTier !== 'wholesale') {
      res.status(400).json({ success: false, error: 'priceTier: retail | wholesale' })
      return
    }

    const customer = await (prisma as any).savdoCustomer.create({
      data: {
        orgId,
        name: String(name).trim(),
        phone: phone || null,
        address: address || null,
        priceTier: priceTier || 'retail',
        ...legalFields(req.body, req.savdoUser!.role),
      },
    })
    res.status(201).json({ success: true, data: customer })
  } catch (err) { next(err) }
}

export async function updateCustomer(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const { id } = req.params
    const { name, phone, address, priceTier, isActive } = req.body

    const existing = await (prisma as any).savdoCustomer.findUnique({ where: { id } })
    if (!existing || existing.orgId !== orgId) {
      res.status(404).json({ success: false, error: 'Mijoz topilmadi' })
      return
    }
    if (priceTier !== undefined && priceTier !== 'retail' && priceTier !== 'wholesale') {
      res.status(400).json({ success: false, error: 'priceTier: retail | wholesale' })
      return
    }

    const customer = await (prisma as any).savdoCustomer.update({
      where: { id },
      data: {
        ...(name !== undefined && { name: String(name).trim() }),
        ...(phone !== undefined && { phone: phone || null }),
        ...(address !== undefined && { address: address || null }),
        ...(priceTier !== undefined && { priceTier }),
        ...(isActive !== undefined && { isActive: Boolean(isActive) }),
        ...legalFields(req.body, req.savdoUser!.role),
      },
    })
    res.json({ success: true, data: customer })
  } catch (err) { next(err) }
}
