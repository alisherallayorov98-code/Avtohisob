// Xavfli amal: qarzni noldan boshlash (faqat admin — routes'da requireEkoAdmin).
// Tasdiq uch qavatli: ibora + o'chadigan jami summa + foydalanuvchi paroli.
import { Response, NextFunction } from 'express'
import bcrypt from 'bcrypt'
import ExcelJS from 'exceljs'
import { prisma } from '../../../lib/prisma'
import { EkoRequest } from '../middleware/ekoAuth'
import { addMonths, getCurrentMonth, isValidMonth } from '../lib/months'
import { logEkoAudit } from '../lib/ekoAudit'
import { applyReset, buildResetPlan, planTotal, undoReset, ResetError } from '../services/debtReset'

export const RESET_PHRASE = 'QARZNI NOLDAN BOSHLASH'
export const UNDO_PHRASE = 'QARZNI QAYTARISH'

/** Kelajakka bir oydan ortiq emas. */
function readMonth(value: unknown): string | null {
  const m = String(value ?? '')
  return isValidMonth(m) && m <= addMonths(getCurrentMonth(), 1) ? m : null
}

const BAD_MONTH = "Boshlanish oyi noto'g'ri (keyingi oydan uzoq bo'lmasin)"

/** Parol: EkoHisob hisobi bo'lsa o'shaniki, AutoHisob orqali kirgan admin bo'lsa asosiy parol. */
async function passwordOk(userId: string, password: unknown): Promise<boolean> {
  if (typeof password !== 'string' || !password) return false
  const db = prisma as any
  const eko = await db.ekoHisobUser.findUnique({ where: { id: userId }, select: { passwordHash: true, isMirror: true } })
  const hash: string | undefined = eko && !eko.isMirror
    ? eko.passwordHash
    : (await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } }))?.passwordHash
  if (!hash) return false
  try { return await bcrypt.compare(password, hash) } catch { return false }
}

// Parolni tanlab topishga qarshi: 15 daqiqada 5 ta xato urinish (jarayon xotirasida)
const fails = new Map<string, { n: number; until: number }>()

async function checkConfirm(req: EkoRequest, res: Response, phrase: string): Promise<boolean> {
  if (String(req.body?.confirmPhrase ?? '').trim() !== phrase) {
    res.status(400).json({ success: false, error: `Tasdiqlash uchun "${phrase}" iborasini yozing` })
    return false
  }
  const id = req.ekoUser!.id
  const f = fails.get(id)
  if (f && f.until > Date.now() && f.n >= 5) {
    res.status(429).json({ success: false, error: "Ko'p xato urinish — 15 daqiqadan keyin qayta urining" })
    return false
  }
  if (!(await passwordOk(id, req.body?.password))) {
    fails.set(id, { n: f && f.until > Date.now() ? f.n + 1 : 1, until: Date.now() + 15 * 60_000 })
    // 401 EMAS — frontend 401'da sessiyani tugatadi
    res.status(403).json({ success: false, error: "Parol noto'g'ri" })
    return false
  }
  fails.delete(id)
  return true
}

async function userName(id: string): Promise<string | null> {
  const db = prisma as any
  const u = await db.ekoHisobUser.findUnique({ where: { id }, select: { fullName: true } })
    ?? await db.user.findUnique({ where: { id }, select: { fullName: true } })
  return u?.fullName ?? null
}

export async function previewDebtReset(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const month = readMonth(req.query.startMonth)
    if (!month) { res.status(400).json({ success: false, error: BAD_MONTH }); return }
    const rows = await buildResetPlan(req.ekoUser!.orgId, month)
    res.json({
      success: true,
      data: {
        startMonth: month, total: planTotal(rows), entities: rows.length,
        rows: rows.map(r => ({ entityId: r.entityId, name: r.name, district: r.district, amount: r.amount })),
      },
    })
  } catch (err) { next(err) }
}

export async function downloadDebtResetPlan(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const month = readMonth(req.query.startMonth)
    if (!month) { res.status(400).json({ success: false, error: BAD_MONTH }); return }
    const rows = await buildResetPlan(req.ekoUser!.orgId, month)
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet("O'chadigan qarz")
    ws.columns = [
      { header: 'Tashkilot', key: 'name', width: 40 },
      { header: 'STIR', key: 'stir', width: 14 },
      { header: 'Tuman', key: 'district', width: 24 },
      { header: "Qarz (so'm)", key: 'amount', width: 18, style: { numFmt: '#,##0' } },
    ]
    ws.getRow(1).font = { bold: true }
    for (const r of rows) ws.addRow(r)
    ws.addRow({ name: 'JAMI', amount: planTotal(rows) }).font = { bold: true }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="qarz_${month}_gacha.xlsx"`)
    await wb.xlsx.write(res)
    res.end()
  } catch (err) { next(err) }
}

export async function runDebtReset(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const month = readMonth(req.body?.startMonth)
    if (!month) { res.status(400).json({ success: false, error: BAD_MONTH }); return }
    const total = Number(String(req.body?.confirmTotal ?? '').replace(/\s/g, ''))
    if (!Number.isInteger(total) || total <= 0) {
      res.status(400).json({ success: false, error: "O'chadigan jami summani yozing" })
      return
    }
    if (!(await checkConfirm(req, res, RESET_PHRASE))) return
    const { orgId, id } = req.ekoUser!
    const out = await applyReset({ orgId, startMonth: month, expectedTotal: total, userId: id, userName: await userName(id) })
    await logEkoAudit(req.ekoUser, {
      action: 'debt.reset', targetType: 'settings', targetId: out.id, amount: Math.min(out.total, 2_000_000_000),
      details: { startMonth: month, total: out.total, entities: out.entities },
    })
    res.json({ success: true, data: out })
  } catch (err) {
    if (err instanceof ResetError) { res.status(err.status).json({ success: false, error: err.message }); return }
    next(err)
  }
}

export async function listDebtResets(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const rows = await (prisma as any).ekoHisobDebtReset.findMany({
      where: { orgId: req.ekoUser!.orgId },
      select: { id: true, startMonth: true, totalAmount: true, entityCount: true, createdByName: true, createdAt: true, undoneAt: true },
      orderBy: { createdAt: 'desc' }, take: 20,
    })
    res.json({ success: true, data: (rows as any[]).map(r => ({ ...r, totalAmount: Number(r.totalAmount) })) })
  } catch (err) { next(err) }
}

export async function undoDebtReset(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!(await checkConfirm(req, res, UNDO_PHRASE))) return
    const out = await undoReset(req.ekoUser!.orgId, req.params.id, req.ekoUser!.id)
    await logEkoAudit(req.ekoUser, {
      action: 'debt.reset.undo', targetType: 'settings', targetId: req.params.id, details: out,
    })
    res.json({ success: true, data: out })
  } catch (err) {
    if (err instanceof ResetError) { res.status(err.status).json({ success: false, error: err.message }); return }
    next(err)
  }
}
