// Savdo — tannarx kalkulyatori (taxminiy import tannarxi).
// Omborga, mahsulotlarga, kirimga TEGMAYDI — faqat saqlanadigan hisob-kitob.
// Hisob mantiqi lib/costCalc.ts'da (pure, testlangan); bu yerda validatsiya,
// tenant tekshiruvi va DB amallari. Har yozuv orgId bilan tekshiriladi.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { paginate, paginatedResponse } from '../../../types'
import { computeCostCalc, parseCalcInput, CalcInput } from '../lib/costCalc'

function bad(res: Response, msg: string, code = 400): void {
  res.status(code).json({ success: false, error: msg })
}

/** Body'dan nom/izoh/kirishni o'qiydi va natijani hisoblaydi. Xato — Error(xabar). */
function readBody(body: any): { name: string; notes: string | null; input: CalcInput; totalCost: number; totalQty: number } {
  const name = String(body?.name ?? '').trim().slice(0, 120)
  if (!name) throw new Error('Hisob-kitobga nom bering (masalan: "Roadboss, dekabr partiyasi")')
  const notes = body?.notes ? String(body.notes).trim().slice(0, 1000) || null : null
  const input = parseCalcInput(body?.input ?? body)
  const result = computeCostCalc(input)
  return { name, notes, input, totalCost: result.grandTotal, totalQty: result.totalQty }
}

async function findOwn(id: string, orgId: string): Promise<any | null> {
  const row = await (prisma as any).savdoCostCalc.findUnique({ where: { id } })
  return row && row.orgId === orgId ? row : null
}

export async function listCostCalcs(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const { page, limit, skip } = paginate(req.query as any)
    const q = String((req.query as any).q || '').trim()
    const where: any = { orgId }
    if (q) where.name = { contains: q, mode: 'insensitive' }
    const [total, rows] = await Promise.all([
      (prisma as any).savdoCostCalc.count({ where }),
      (prisma as any).savdoCostCalc.findMany({
        where, skip, take: limit,
        select: { id: true, name: true, notes: true, totalCost: true, totalQty: true, createdByName: true, createdAt: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      }),
    ])
    res.json(paginatedResponse(rows, total, page, limit))
  } catch (err) { next(err) }
}

export async function getCostCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const row = await findOwn(req.params.id, req.savdoUser!.orgId)
    if (!row) { bad(res, 'Hisob-kitob topilmadi', 404); return }
    res.json({ success: true, data: row })
  } catch (err) { next(err) }
}

export async function createCostCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    let data
    try { data = readBody(req.body) } catch (e: any) { bad(res, e.message); return }
    const row = await (prisma as any).savdoCostCalc.create({
      data: {
        orgId: actor.orgId,
        name: data.name,
        notes: data.notes,
        input: data.input as any,
        totalCost: data.totalCost,
        totalQty: data.totalQty,
        createdById: actor.id,
        createdByName: actor.email || null,
      },
    })
    res.status(201).json({ success: true, data: row, message: 'Hisob-kitob saqlandi' })
  } catch (err) { next(err) }
}

export async function updateCostCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const existing = await findOwn(req.params.id, orgId)
    if (!existing) { bad(res, 'Hisob-kitob topilmadi', 404); return }
    let data
    try { data = readBody(req.body) } catch (e: any) { bad(res, e.message); return }
    const row = await (prisma as any).savdoCostCalc.update({
      where: { id: existing.id },
      data: { name: data.name, notes: data.notes, input: data.input as any, totalCost: data.totalCost, totalQty: data.totalQty },
    })
    res.json({ success: true, data: row, message: 'Hisob-kitob yangilandi' })
  } catch (err) { next(err) }
}

// Bu buxgalteriya yozuvi emas (omborga ta'sir qilmaydi) — o'chirish mumkin,
// lekin faqat aniq id + shu tashkilot doirasida.
export async function deleteCostCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const existing = await findOwn(req.params.id, orgId)
    if (!existing) { bad(res, 'Hisob-kitob topilmadi', 404); return }
    await (prisma as any).savdoCostCalc.delete({ where: { id: existing.id } })
    res.json({ success: true, message: "Hisob-kitob o'chirildi" })
  } catch (err) { next(err) }
}
