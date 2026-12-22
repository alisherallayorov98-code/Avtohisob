// Akt sverka hujjatlarini yuklash — YAGONA joy.
//
// `controllers/reconciliation.ts` (akt sverka) ham, `services/integrityService.ts` (pul yaxlitligi, D tekshiruvi)
// ham shu funksiyani chaqiradi: ikkala tomon bir xil hujjatlar to'plamidan hisoblaydi, nusxa yo'q.
// Natija `lib/reconciliation.buildReconciliation` va `lib/debtMath.getEntityBalance` kirishiga mos.
//
// TENANT: har so'rov `orgId` bilan cheklangan (to'lov va hisobda orgId ustuni yo'q — tashkilot orqali).

import { prisma } from '../../../lib/prisma'

export interface ReconChargeDoc {
  month: string
  expectedAmount: number
  paidAmount: number
}

export interface ReconTalonDoc {
  date: Date
  amount: number
  volume: number | null
  note: string | null
  paid: boolean
  paidAmount: number
}

export interface ReconPaymentDoc {
  paidAt: Date
  amount: number
  month: string
  note: string | null
  receiptNumber: string | null
}

export interface ReconDocs {
  billingMode: string
  /** faqat monthly_fixed tashkilot uchun (aks holda bo'sh) */
  charges: ReconChargeDoc[]
  /** faqat talon tashkilot uchun (aks holda bo'sh) */
  talons: ReconTalonDoc[]
  payments: ReconPaymentDoc[]
}

/** PostgreSQL parametr chegarasi 32767 — id ro'yxati shundan kichik bo'laklarga bo'linadi. */
const ID_CHUNK = 5000

/**
 * Tashkilotlarning akt sverka hujjatlarini yuklaydi. Tartib: hisoblar oy bo'yicha, talonlar sana bo'yicha,
 * to'lovlar `paidAt` bo'yicha (eski controller bilan bir xil). Berilgan har tashkilot uchun yozuv qaytadi
 * (hujjati yo'q bo'lsa — bo'sh ro'yxatlar bilan).
 */
export async function loadReconciliationDocs(
  orgId: string,
  entities: { id: string; billingMode: string }[],
): Promise<Map<string, ReconDocs>> {
  const out = new Map<string, ReconDocs>()
  for (const e of entities) {
    out.set(e.id, { billingMode: e.billingMode, charges: [], talons: [], payments: [] })
  }

  for (let i = 0; i < entities.length; i += ID_CHUNK) {
    const chunk = entities.slice(i, i + ID_CHUNK)
    const allIds = chunk.map(e => e.id)
    const monthlyIds = chunk.filter(e => e.billingMode === 'monthly_fixed').map(e => e.id)
    const talonIds = chunk.filter(e => e.billingMode === 'talon').map(e => e.id)

    const [charges, talons, payments] = await Promise.all([
      monthlyIds.length > 0
        ? prisma.ekoHisobCharge.findMany({
            where: { entityId: { in: monthlyIds }, entity: { orgId } },
            select: { entityId: true, month: true, expectedAmount: true, paidAmount: true },
            orderBy: { month: 'asc' },
          })
        : Promise.resolve([]),
      talonIds.length > 0
        ? prisma.ekoHisobTalon.findMany({
            where: { entityId: { in: talonIds }, orgId },
            select: { entityId: true, date: true, amount: true, volume: true, note: true, paid: true, paidAmount: true },
            orderBy: { date: 'asc' },
          })
        : Promise.resolve([]),
      prisma.ekoHisobPayment.findMany({
        where: { entityId: { in: allIds }, entity: { orgId } },
        select: {
          entityId: true, paidAt: true, amount: true, month: true, note: true,
          receipt: { select: { receiptNumber: true } },
        },
        orderBy: { paidAt: 'asc' },
      }),
    ])

    for (const c of charges) {
      out.get(c.entityId)?.charges.push({ month: c.month, expectedAmount: c.expectedAmount, paidAmount: c.paidAmount })
    }
    for (const t of talons) {
      out.get(t.entityId)?.talons.push({
        date: t.date, amount: t.amount, volume: t.volume ?? null, note: t.note ?? null,
        paid: t.paid, paidAmount: t.paidAmount,
      })
    }
    for (const p of payments) {
      out.get(p.entityId)?.payments.push({
        paidAt: p.paidAt, amount: p.amount, month: p.month, note: p.note ?? null,
        receiptNumber: p.receipt?.receiptNumber ?? null,
      })
    }
  }
  return out
}
