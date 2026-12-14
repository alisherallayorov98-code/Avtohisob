// Savdo — MAVJUD sotuvni rassrochkaga o'tkazish (yoki rassrochka shartlarini o'zgartirish).
// Tizim ishga tushishidan oldin "qarzga" yozilgan, aslida bo'lib to'lashga sotilgan sotuvlar uchun.
// To'lov yozuvi YARATILMAYDI: sotuvga avval yozilgan to'lovlar grafik oylarini eng eskisidan
// o'zi yopadi (lib/installmentMath.applyPayments — summa bo'yicha, sana bo'yicha emas).
// Sotuv sanasi, tovarlar, qoldiq va tannarx o'zgarmaydi; faqat jami (ustama) va muddat.

import { prisma } from '../../../lib/prisma'
import { SavdoError } from '../lib/savdoError'
import { writeAudit } from '../lib/audit'
import { parseInstallment, resolveInstallment, InstallmentInput } from './saleService'

export interface ConvertInput {
  orgId: string
  saleId: string
  actorId: string | null
  terms: InstallmentInput
  reason?: string | null
}

export async function convertSaleToInstallment(input: ConvertInput) {
  const { orgId, saleId } = input
  const sale = await (prisma as any).savdoSale.findUnique({ where: { id: saleId } })
  if (!sale || sale.orgId !== orgId) throw new SavdoError('Sotuv topilmadi', 404)
  if (sale.status !== 'completed') throw new SavdoError("Bekor qilingan sotuvni rassrochkaga o'tkazib bo'lmaydi")
  if (sale.saleType === 'pos') throw new SavdoError("Kassa (POS) sotuvini rassrochkaga o'tkazib bo'lmaydi")
  if (!sale.customerId) throw new SavdoError("Mijozsiz sotuvni rassrochkaga o'tkazib bo'lmaydi")
  if (sale.paymentType === 'cash') {
    throw new SavdoError("Naqd sotuv rassrochkaga o'tkazilmaydi — avval sotuvni tahrirlab to'lov turini \"Qarzga\" qiling")
  }

  const inst = parseInstallment(input.terms, 'credit', sale.saleType)
  if (!inst) throw new SavdoError('Rassrochka oylar sonini kiriting')
  // Tovar summasi: mavjud ustama (shartlar qayta o'zgartirilayotgan bo'lsa) olib tashlanadi
  const goodsTotal = Math.round((Number(sale.totalAmount) - Number(sale.installmentMarkup ?? 0)) * 100) / 100
  const res = resolveInstallment(goodsTotal, inst, sale.createdAt)

  return prisma.$transaction(async (tx: any) => {
    // Parallel tahrir/bekor qilishdan himoya: holat hali 'completed' bo'lsagina yoziladi
    const claim = await tx.savdoSale.updateMany({
      where: { id: saleId, orgId, status: 'completed' },
      data: { paymentType: 'credit', totalAmount: res.total, dueDate: res.dueDate, ...res.data },
    })
    if (claim.count === 0) throw new SavdoError("Sotuv holati o'zgargan — sahifani yangilang", 409)
    await writeAudit(tx, {
      orgId, entity: 'sale', entityId: saleId, entityLabel: sale.documentNumber, action: 'edit',
      reason: (input.reason || '').trim() || (sale.installmentMonths ? "Rassrochka shartlari o'zgartirildi" : "Rassrochkaga o'tkazildi"),
      before: {
        paymentType: sale.paymentType, totalAmount: Number(sale.totalAmount), dueDate: sale.dueDate,
        installmentMonths: sale.installmentMonths, installmentDown: sale.installmentDown != null ? Number(sale.installmentDown) : null,
        installmentMarkupPct: sale.installmentMarkupPct != null ? Number(sale.installmentMarkupPct) : null,
      },
      after: {
        paymentType: 'credit', totalAmount: res.total, dueDate: res.dueDate,
        installmentMonths: inst.months, installmentDown: inst.downPayment, installmentMarkupPct: inst.markupPct,
        installmentFirstDue: res.data.installmentFirstDue,
      },
      userId: input.actorId,
    })
    return { id: saleId, total: res.total }
  })
}
