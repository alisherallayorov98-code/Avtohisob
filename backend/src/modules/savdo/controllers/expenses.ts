// Savdo — xarajat hisobga olish (ijara/transport/ish haqi ...).
// Maqsad: sof foyda = yalpi foyda - davr xarajatlari.
// Hisob mantiqi lib/expenseMath.ts'da (sof funksiyalar, testlangan) — bu yerda
// faqat validatsiya, tenant tekshiruvi va DB amallari.
// Xarajat O'CHIRILMAYDI — cancelled=true bilan bekor qilinadi (audit izi),
// purchases.ts'dagi cancelPurchase pattern bilan bir xil.

import { Response, NextFunction } from 'express'
import { formatUzDate } from '../../../lib/dateFormat'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { ensureSavdoActor } from '../lib/savdoActor'
import { paginate, paginatedResponse } from '../../../types'
import { savdoDateRange } from '../lib/dateRange'
import { newWorkbook, styleWorksheet, sendWorkbook } from '../lib/xlsx'
import { SavdoError } from '../lib/savdoError'
import { resolveCashSmena } from '../services/savdoPaymentService'
import { requireReason, writeAudit } from '../lib/audit'
import {
  isValidCategory,
  sumExpenses,
  groupExpensesByCategory,
  EXPENSE_CATEGORY_LABELS,
} from '../lib/expenseMath'

// Bir nol ortiq yozilgan summani ushlash uchun yuqori chegara
// (savdoPaymentService.ts'dagi MAX_PAYMENT bilan bir xil g'oya).
const MAX_EXPENSE = 1_000_000_000

function buildWhere(orgId: string, q: Record<string, string>): any {
  const where: any = { orgId }
  if (q.category) where.category = q.category
  if (q.warehouseId) where.warehouseId = q.warehouseId
  const dateFilter = savdoDateRange(q.from, q.to)
  if (dateFilter) where.spentAt = dateFilter
  return where
}

/** Sana matnini xavfsiz Date'ga aylantiradi; noto'g'ri bo'lsa null. */
function parseDate(raw: unknown): Date | null {
  if (raw === undefined || raw === null || raw === '') return null
  const d = new Date(String(raw))
  return isNaN(d.getTime()) ? null : d
}

async function assertWarehouse(warehouseId: string, orgId: string): Promise<void> {
  const wh = await (prisma as any).savdoWarehouse.findUnique({ where: { id: warehouseId } })
  if (!wh || wh.orgId !== orgId) throw new SavdoError('Ombor topilmadi', 404)
}

export async function listExpenses(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const q = req.query as Record<string, string>
    const { page, limit, skip } = paginate(req.query)
    const where = buildWhere(orgId, q)

    const [total, rows, allRows] = await Promise.all([
      (prisma as any).savdoExpense.count({ where }),
      (prisma as any).savdoExpense.findMany({
        where, skip, take: limit,
        include: { warehouse: { select: { id: true, name: true } } },
        orderBy: { spentAt: 'desc' },
      }),
      // Xulosa BUTUN filtr bo'yicha hisoblanadi (faqat joriy sahifa emas)
      (prisma as any).savdoExpense.findMany({
        where, select: { category: true, amount: true, cancelled: true },
      }),
    ])

    const plain = allRows.map((r: any) => ({
      category: r.category,
      amount: Number(r.amount),
      cancelled: r.cancelled,
    }))
    const summary = {
      totalAmount: sumExpenses(plain),
      byCategory: groupExpensesByCategory(plain),
    }

    const body = paginatedResponse(rows, total, page, limit)
    res.json({ ...body, summary })
  } catch (err) {
    if (err instanceof SavdoError) {
      res.status(err.statusCode).json({ success: false, error: err.message })
      return
    }
    next(err)
  }
}

export async function createExpense(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    const { orgId } = actor
    const { category, amount, spentAt, note, warehouseId, fromKassa, kassaSmenaId } = req.body

    if (!isValidCategory(category)) {
      res.status(400).json({ success: false, error: 'Kategoriya noto\'g\'ri' })
      return
    }
    const sum = Number(amount)
    if (!Number.isFinite(sum) || sum <= 0) {
      res.status(400).json({ success: false, error: 'Summa musbat son bo\'lishi kerak' })
      return
    }
    if (sum > MAX_EXPENSE) {
      res.status(400).json({ success: false, error: 'Summa juda katta — bir nol ortiq yozilmadimi?' })
      return
    }
    const date = parseDate(spentAt)
    if (spentAt && !date) {
      res.status(400).json({ success: false, error: 'Sana noto\'g\'ri' })
      return
    }
    if (warehouseId) await assertWarehouse(String(warehouseId), orgId)

    const createdById = await ensureSavdoActor(actor)
    // Kassadan naqd to'langan bo'lsa — ochiq smenaga bog'lanadi (kassa daftarida kutilgan qoldiqdan ayriladi)
    let smenaId: string | null = null
    if (fromKassa === true || kassaSmenaId) {
      smenaId = await resolveCashSmena(orgId, createdById, kassaSmenaId || null, warehouseId || null)
      if (!smenaId) throw new SavdoError('Ochiq kassa smenasi topilmadi (yoki bir nechta ochiq) — kassani tanlang')
    }

    const expense = await (prisma as any).savdoExpense.create({
      data: {
        orgId,
        kassaSmenaId: smenaId,
        category,
        amount: sum,
        spentAt: date || new Date(),
        note: note ? String(note).trim() || null : null,
        warehouseId: warehouseId || null,
        createdById,
      },
      include: { warehouse: { select: { id: true, name: true } } },
    })

    res.status(201).json({ success: true, data: expense, message: 'Xarajat qayd etildi' })
  } catch (err) {
    if (err instanceof SavdoError) {
      res.status(err.statusCode).json({ success: false, error: err.message })
      return
    }
    next(err)
  }
}

export async function updateExpense(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const { id } = req.params
    const { category, amount, spentAt, note, warehouseId } = req.body

    const existing = await (prisma as any).savdoExpense.findUnique({ where: { id } })
    if (!existing || existing.orgId !== orgId) {
      res.status(404).json({ success: false, error: 'Xarajat topilmadi' })
      return
    }
    if (existing.cancelled) {
      res.status(400).json({ success: false, error: 'Bekor qilingan xarajatni tahrirlab bo\'lmaydi' })
      return
    }

    const data: any = {}

    if (category !== undefined) {
      if (!isValidCategory(category)) {
        res.status(400).json({ success: false, error: 'Kategoriya noto\'g\'ri' })
        return
      }
      data.category = category
    }
    if (amount !== undefined) {
      const sum = Number(amount)
      if (!Number.isFinite(sum) || sum <= 0) {
        res.status(400).json({ success: false, error: 'Summa musbat son bo\'lishi kerak' })
        return
      }
      if (sum > MAX_EXPENSE) {
        res.status(400).json({ success: false, error: 'Summa juda katta — bir nol ortiq yozilmadimi?' })
        return
      }
      data.amount = sum
    }
    if (spentAt !== undefined) {
      const date = parseDate(spentAt)
      if (!date) {
        res.status(400).json({ success: false, error: 'Sana noto\'g\'ri' })
        return
      }
      data.spentAt = date
    }
    if (note !== undefined) data.note = note ? String(note).trim() || null : null
    if (warehouseId !== undefined) {
      if (warehouseId) await assertWarehouse(String(warehouseId), orgId)
      data.warehouseId = warehouseId || null
    }

    if (existing.cancelled) {
      res.status(400).json({ success: false, error: 'Bekor qilingan xarajatni tahrirlab bo\'lmaydi' })
      return
    }
    // Yopilgan kassa smenasidagi naqd xarajat summasi o'zgarsa, smena hisobi buziladi
    if (existing.kassaSmenaId && data.amount !== undefined && Number(data.amount) !== Number(existing.amount)) {
      const sm = await (prisma as any).savdoKassaSmena.findUnique({ where: { id: existing.kassaSmenaId }, select: { status: true } })
      if (sm?.status === 'closed') {
        res.status(409).json({ success: false, error: 'Bu xarajat yopilgan kassa smenasidan to\'langan — summasini o\'zgartirib bo\'lmaydi. Bekor qilib, yangisini kiriting.' })
        return
      }
    }
    const actorId = await ensureSavdoActor(req.savdoUser!)
    const pick = (e: any) => ({ category: e.category, amount: Number(e.amount), spentAt: e.spentAt, note: e.note, warehouseId: e.warehouseId })
    const updated = await prisma.$transaction(async (tx: any) => {
      const u = await tx.savdoExpense.update({
        where: { id },
        data,
        include: { warehouse: { select: { id: true, name: true } } },
      })
      await writeAudit(tx, {
        orgId, entity: 'expense', entityId: id, entityLabel: `${existing.category} · ${Number(existing.amount).toLocaleString('ru-RU')} so'm`,
        action: 'edit', reason: String(req.body?.reason || '').trim() || 'Xarajat tahrirlandi',
        before: pick(existing), after: pick(u), userId: actorId,
      })
      return u
    })

    res.json({ success: true, data: updated, message: 'Xarajat yangilandi' })
  } catch (err) {
    if (err instanceof SavdoError) {
      res.status(err.statusCode).json({ success: false, error: err.message })
      return
    }
    next(err)
  }
}

// O'chirmaydi — bekor qiladi (kim va qachon bekor qilgani saqlanadi).
export async function cancelExpense(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    const { orgId } = actor
    const { id } = req.params

    const existing = await (prisma as any).savdoExpense.findUnique({ where: { id } })
    if (!existing || existing.orgId !== orgId) {
      res.status(404).json({ success: false, error: 'Xarajat topilmadi' })
      return
    }
    if (existing.cancelled) {
      res.status(400).json({ success: false, error: 'Bu xarajat allaqachon bekor qilingan' })
      return
    }

    const reason = requireReason(req.body?.reason)
    const cancelledById = await ensureSavdoActor(actor)

    await prisma.$transaction(async (tx: any) => {
      const r = await tx.savdoExpense.updateMany({
        where: { id, orgId, cancelled: false },
        data: { cancelled: true, cancelledById, cancelledAt: new Date() },
      })
      if (r.count === 0) throw new SavdoError('Bu xarajat allaqachon bekor qilingan', 409)
      await writeAudit(tx, {
        orgId, entity: 'expense', entityId: id, entityLabel: `${existing.category} · ${Number(existing.amount).toLocaleString('ru-RU')} so'm`,
        action: 'cancel', reason, userId: cancelledById,
        before: { category: existing.category, amount: Number(existing.amount), spentAt: existing.spentAt, note: existing.note, kassaSmenaId: existing.kassaSmenaId },
      })
    })

    res.json({ success: true, data: null, message: 'Xarajat bekor qilindi' })
  } catch (err) {
    if (err instanceof SavdoError) {
      res.status(err.statusCode).json({ success: false, error: err.message })
      return
    }
    next(err)
  }
}

export async function exportExpensesXlsx(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const q = req.query as Record<string, string>
    const where = buildWhere(orgId, q)

    const rows = await (prisma as any).savdoExpense.findMany({
      where,
      include: { warehouse: { select: { name: true } } },
      orderBy: { spentAt: 'desc' },
    })

    const { wb, ws } = newWorkbook('Xarajatlar')
    ws.columns = [
      { header: 'Sana', key: 'date', width: 14 },
      { header: 'Kategoriya', key: 'category', width: 18 },
      { header: 'Summa', key: 'amount', width: 16 },
      { header: 'Ombor', key: 'warehouse', width: 18 },
      { header: 'Izoh', key: 'note', width: 32 },
      { header: 'Holat', key: 'status', width: 16 },
    ]
    for (const r of rows) {
      ws.addRow({
        date: formatUzDate(new Date(r.spentAt)),
        category: EXPENSE_CATEGORY_LABELS[r.category] || r.category,
        amount: Number(r.amount),
        warehouse: r.warehouse?.name || '',
        note: r.note || '',
        status: r.cancelled ? 'Bekor qilingan' : 'Faol',
      })
    }

    // JAMI qatori — faqat bekor qilinmagan xarajatlar
    const total = sumExpenses(rows.map((r: any) => ({ amount: Number(r.amount), cancelled: r.cancelled })))
    const totalRow = ws.addRow({ date: 'JAMI', amount: total })
    totalRow.font = { bold: true }

    styleWorksheet(ws)
    await sendWorkbook(wb, 'xarajatlar.xlsx', res)
  } catch (err) { next(err) }
}
