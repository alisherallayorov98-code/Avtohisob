// "Qarzni noldan boshlash" — o'qish, qo'llash va bekor qilish. Hisob qoidasi lib/debtReset.ts'da.
import { prisma } from '../../../lib/prisma'
import { planEntityReset, EntityReset } from '../lib/debtReset'
import { chargeRowStatus, talonPaidPart } from '../lib/debtMath'

export interface ResetRow extends EntityReset {
  entityId: string
  name: string
  stir: string | null
  district: string
}

const TX = { timeout: 120_000, maxWait: 20_000 }

/** Yozuvlarni parallel o'zgartirishdan to'sadi (o'qish ochiq qoladi). */
async function lockMoneyTables(tx: any): Promise<void> {
  await tx.$executeRawUnsafe('LOCK TABLE "ekohisob_charges", "ekohisob_talons" IN EXCLUSIVE MODE')
}

export async function buildResetPlan(orgId: string, startMonth: string, db: any = prisma): Promise<ResetRow[]> {
  const entities = await db.ekoHisobLegalEntity.findMany({
    where: { orgId, billingMode: { in: ['monthly_fixed', 'talon'] } },
    select: {
      id: true, name: true, stir: true, billingMode: true,
      district: { select: { name: true } },
      charges: { select: { id: true, month: true, expectedAmount: true, paidAmount: true } },
      talons: { select: { id: true, date: true, amount: true, paid: true, paidAmount: true } },
    },
    orderBy: { name: 'asc' },
  })
  return (entities as any[])
    .map(e => ({
      entityId: e.id, name: e.name, stir: e.stir, district: e.district?.name ?? '',
      ...planEntityReset(e, startMonth),
    }))
    .filter(r => r.amount > 0)
}

export const planTotal = (rows: ResetRow[]): number => rows.reduce((s, r) => s + r.amount, 0)

export class ResetError extends Error {
  constructor(message: string, public status = 409) { super(message) }
}

export async function applyReset(input: {
  orgId: string; startMonth: string; expectedTotal: number; userId: string; userName: string | null
}): Promise<{ id: string; total: number; entities: number }> {
  return prisma.$transaction(async (tx: any) => {
    await lockMoneyTables(tx)
    const rows = await buildResetPlan(input.orgId, input.startMonth, tx)
    const total = planTotal(rows)
    if (total !== input.expectedTotal) {
      throw new ResetError(`Summa mos emas: hozir o'chadigan qarz ${total.toLocaleString('ru-RU')} so'm. Hisobotni yangilang.`)
    }
    for (const r of rows) {
      for (const c of r.charges) await tx.ekoHisobCharge.update({ where: { id: c.id }, data: c.after })
      for (const t of r.talons) await tx.ekoHisobTalon.update({ where: { id: t.id }, data: t.after })
    }
    const prev = await tx.ekoHisobOrgSettings.findUnique({ where: { orgId: input.orgId }, select: { debtStartMonth: true } })
    await tx.ekoHisobOrgSettings.upsert({
      where: { orgId: input.orgId },
      create: { orgId: input.orgId, debtStartMonth: input.startMonth },
      update: { debtStartMonth: input.startMonth },
    })
    await tx.ekoHisobLegalEntity.updateMany({
      where: { id: { in: rows.map(r => r.entityId) }, debtLevel: { in: ['warning', 'overdue', 'critical'] } },
      data: { debtLevel: 'current' },
    })
    const rec = await tx.ekoHisobDebtReset.create({
      data: {
        orgId: input.orgId, startMonth: input.startMonth, prevStartMonth: prev?.debtStartMonth ?? null,
        totalAmount: BigInt(total), entityCount: rows.length,
        changes: rows.map(r => ({ entityId: r.entityId, amount: r.amount, charges: r.charges, talons: r.talons })),
        createdBy: input.userId, createdByName: input.userName,
      },
      select: { id: true },
    })
    return { id: rec.id, total, entities: rows.length }
  }, TX)
}

/** Faqat oxirgi amal. Keyin o'zgargan yozuv (kutilgan summasi boshqacha) tegilmaydi. */
export async function undoReset(orgId: string, id: string, userId: string): Promise<{ restored: number; skipped: number }> {
  return prisma.$transaction(async (tx: any) => {
    await lockMoneyTables(tx)
    const last = await tx.ekoHisobDebtReset.findFirst({ where: { orgId, undoneAt: null }, orderBy: { createdAt: 'desc' } })
    if (!last || last.id !== id) throw new ResetError("Faqat oxirgi amalni bekor qilish mumkin")
    let restored = 0
    let skipped = 0
    for (const e of last.changes as any[]) {
      for (const c of e.charges) {
        const cur = await tx.ekoHisobCharge.findUnique({ where: { id: c.id } })
        if (!cur || cur.expectedAmount !== c.after.expectedAmount) { skipped++; continue }
        const expectedAmount = c.before.expectedAmount
        await tx.ekoHisobCharge.update({ where: { id: c.id }, data: { expectedAmount, status: chargeRowStatus(expectedAmount, cur.paidAmount) } })
        restored++
      }
      for (const t of e.talons) {
        const cur = await tx.ekoHisobTalon.findUnique({ where: { id: t.id } })
        if (!cur || cur.amount !== t.after.amount) { skipped++; continue }
        const paidAmount = talonPaidPart(cur)
        await tx.ekoHisobTalon.update({ where: { id: t.id }, data: { amount: t.before.amount, paidAmount, paid: paidAmount >= t.before.amount } })
        restored++
      }
    }
    await tx.ekoHisobOrgSettings.update({ where: { orgId }, data: { debtStartMonth: last.prevStartMonth } })
    await tx.ekoHisobDebtReset.update({ where: { id }, data: { undoneAt: new Date(), undoneBy: userId } })
    return { restored, skipped }
  }, TX)
}
