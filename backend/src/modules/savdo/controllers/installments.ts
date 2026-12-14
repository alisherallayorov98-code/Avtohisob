// Savdo — RASSROCHKA shartnomalari: ro'yxat (faol / muddati o'tgan / yopilgan), bitta
// shartnoma grafigi, chop etiladigan to'lov grafigi va Excel. Grafik saqlanmaydi —
// sotuv maydonlari + sotuvga to'langan summadan lib/installmentMath.ts quradi.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { formatUzDate } from '../../../lib/dateFormat'
import { SavdoRequest } from '../middleware/savdoAuth'
import { ownerScopeFilter } from '../lib/savdoPermissions'
import { buildSchedule, applyPayments, uzDay, InstallmentState } from '../lib/installmentMath'
import { printPage, sellerRows } from '../lib/printLayout'
import { newWorkbook, styleWorksheet, sendWorkbook } from '../lib/xlsx'
import { qn } from '../lib/qty'
import { esc, amountInWords } from './receiptPrint'
import { ensureSavdoActor } from '../lib/savdoActor'
import { SavdoError } from '../lib/savdoError'
import { convertSaleToInstallment } from '../services/installmentService'

type InstFilter = 'active' | 'overdue' | 'closed' | 'all'

const fmt = (n: number): string => Math.round(n).toLocaleString('ru-RU')
const dayLabel = (day: string): string => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`

/** Sotuv yozuvidan grafik + to'lovlar holati */
export function installmentState(sale: any, paidTotal: number, today: string): InstallmentState {
  const schedule = buildSchedule({
    saleDay: uzDay(sale.createdAt),
    firstDue: uzDay(sale.installmentFirstDue),
    total: Number(sale.totalAmount),
    downPayment: Number(sale.installmentDown ?? 0),
    months: sale.installmentMonths,
  })
  return applyPayments(schedule, paidTotal, today)
}

function scopeWhere(req: SavdoRequest) {
  const actor = req.savdoUser!
  const scope = ownerScopeFilter(actor.role, 'sales.viewAll', 'soldById', actor.id)
  return { orgId: actor.orgId, installmentMonths: { not: null }, ...(scope ?? {}) }
}

async function loadList(req: SavdoRequest) {
  const q = req.query as Record<string, string>
  const filter: InstFilter = (['active', 'overdue', 'closed', 'all'] as const).includes(q.status as InstFilter) ? q.status as InstFilter : 'active'
  const search = String(q.search || '').trim()
  const sales = await (prisma as any).savdoSale.findMany({
    where: {
      ...scopeWhere(req), status: 'completed',
      ...(search && {
        OR: [
          { documentNumber: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { customer: { phone: { contains: search } } },
        ],
      }),
    },
    select: {
      id: true, documentNumber: true, createdAt: true, totalAmount: true, installmentMonths: true, installmentDown: true,
      installmentMarkupPct: true, installmentMarkup: true, installmentFirstDue: true,
      customer: { select: { id: true, name: true, phone: true } },
      payments: { where: { cancelled: false }, select: { amount: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 2000,
  })
  const today = uzDay(new Date())
  const monthEnd = (() => { const [y, m] = today.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) })()
  const all = sales.map((s: any) => {
    const paid = s.payments.reduce((a: number, p: any) => a + Number(p.amount), 0)
    const st = installmentState(s, paid, today)
    const dueThisMonth = st.rows.filter(r => r.remaining > 0 && r.dueDate >= today && r.dueDate <= monthEnd).reduce((a, r) => a + r.remaining, 0)
    return {
      id: s.id, documentNumber: s.documentNumber, createdAt: s.createdAt, customer: s.customer,
      months: s.installmentMonths, downPayment: Number(s.installmentDown ?? 0),
      markupPct: Number(s.installmentMarkupPct ?? 0), markup: Number(s.installmentMarkup ?? 0),
      total: st.total, paid: st.paid, remaining: st.remaining, overdueAmount: st.overdueAmount, overdueDays: st.overdueDays,
      next: st.next, closed: st.closed, dueThisMonth: Math.round(dueThisMonth * 100) / 100,
      paidMonths: st.rows.filter(r => r.no > 0 && r.status === 'paid').length,
    }
  })
  const open = all.filter((r: any) => !r.closed)
  const summary = {
    activeCount: open.length,
    outstanding: open.reduce((a: number, r: any) => a + r.remaining, 0),
    overdueCount: open.filter((r: any) => r.overdueAmount > 0).length,
    overdueAmount: open.reduce((a: number, r: any) => a + r.overdueAmount, 0),
    dueThisMonth: open.reduce((a: number, r: any) => a + r.dueThisMonth, 0),
  }
  const rows = all.filter((r: any) =>
    filter === 'all' ? true : filter === 'closed' ? r.closed : filter === 'overdue' ? r.overdueAmount > 0 : !r.closed)
  // Muddati o'tganlar — eng ko'p kechikkan birinchi
  if (filter === 'overdue') rows.sort((a: any, b: any) => b.overdueDays - a.overdueDays)
  return { rows, summary, filter }
}

export async function listInstallments(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { rows, summary } = await loadList(req)
    res.json({ success: true, data: rows, summary })
  } catch (err) { next(err) }
}

async function loadOne(req: SavdoRequest) {
  const sale = await (prisma as any).savdoSale.findFirst({
    where: { ...scopeWhere(req), id: req.params.id },
    include: {
      customer: true,
      warehouse: { select: { name: true } },
      lines: { include: { product: { select: { name: true, sku: true, unit: true } } } },
      payments: { where: { cancelled: false }, orderBy: { paidAt: 'asc' }, select: { id: true, amount: true, method: true, paidAt: true, note: true } },
    },
  })
  if (!sale) return null
  const paid = sale.payments.reduce((a: number, p: any) => a + Number(p.amount), 0)
  const state = installmentState(sale, paid, uzDay(new Date()))
  return { sale, state }
}

export async function getInstallment(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await loadOne(req)
    if (!r) { res.status(404).json({ success: false, error: 'Rassrochka topilmadi' }); return }
    const { sale, state } = r
    res.json({
      success: true,
      data: {
        id: sale.id, documentNumber: sale.documentNumber, createdAt: sale.createdAt, status: sale.status,
        customer: { id: sale.customer?.id, name: sale.customer?.name, phone: sale.customer?.phone },
        months: sale.installmentMonths, downPayment: Number(sale.installmentDown ?? 0),
        markupPct: Number(sale.installmentMarkupPct ?? 0), markup: Number(sale.installmentMarkup ?? 0),
        payments: sale.payments.map((p: any) => ({ ...p, amount: Number(p.amount) })),
        ...state,
      },
    })
  } catch (err) { next(err) }
}

const STATUS_LABEL: Record<string, string> = { paid: "To'langan", partial: 'Qisman', overdue: "Muddati o'tgan", upcoming: 'Kutilmoqda' }

/** A4 "Rassrochka to'lov grafigi" — mijoz bilan imzolanadi (2 tomon). */
export async function printInstallment(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await loadOne(req)
    if (!r) { res.status(404).json({ success: false, error: 'Rassrochka topilmadi' }); return }
    const { sale, state } = r
    const settings = await (prisma as any).savdoOrgSettings.findUnique({ where: { orgId: req.savdoUser!.orgId } })
    const c = sale.customer || {}
    const goods = sale.lines.map((l: any, i: number) => `<tr><td class="c">${i + 1}</td><td>${esc(l.product.name)}</td>
      <td class="c">${esc(l.product.unit)}</td><td class="r">${qn(l.quantity).toLocaleString('ru-RU', { maximumFractionDigits: 3 })}</td>
      <td class="r">${fmt(Number(l.unitPrice))}</td><td class="r">${fmt(Number(l.lineTotal ?? Number(l.unitPrice) * qn(l.quantity)))}</td></tr>`).join('')
    const sched = state.rows.map(row => `<tr>
      <td class="c">${row.no === 0 ? "Boshl." : row.no}</td><td class="c">${dayLabel(row.dueDate)}</td>
      <td class="r"><b>${fmt(row.amount)}</b></td><td class="r">${row.paid ? fmt(row.paid) : ''}</td>
      <td class="r">${row.remaining ? fmt(row.remaining) : '—'}</td><td class="c">${STATUS_LABEL[row.status]}</td><td></td></tr>`).join('')
    const goodsTotal = Number(sale.totalAmount) - Number(sale.installmentMarkup ?? 0)
    const body = `
      <div class="head"><h1>RASSROCHKA TO'LOV GRAFIGI</h1>
        <div class="no">Sotuv<b>№ ${esc(sale.documentNumber)}</b>${formatUzDate(sale.createdAt)}</div></div>
      <div class="parties">
        <div class="party"><table class="info">${sellerRows(settings, esc)}</table></div>
        <div class="party"><table class="info">
          <tr><td class="k">Xaridor</td><td class="v">${esc(c.name || '—')}</td></tr>
          ${c.phone ? `<tr><td class="k">Telefon</td><td class="v">${esc(c.phone)}</td></tr>` : ''}
          ${c.address ? `<tr><td class="k">Manzil</td><td class="v">${esc(c.address)}</td></tr>` : ''}
          ${c.stir ? `<tr><td class="k">STIR</td><td class="v">${esc(c.stir)}</td></tr>` : ''}
        </table></div>
      </div>
      <h3 class="sec">Tovarlar</h3>
      <table class="items"><thead><tr><th style="width:5%">№</th><th>Nomi</th><th style="width:8%">Birlik</th>
        <th style="width:10%">Miqdor</th><th style="width:15%">Narx</th><th style="width:16%">Summa</th></tr></thead>
        <tbody>${goods}</tbody></table>
      <div class="sumgrid" style="grid-template-columns:repeat(5,1fr)">
        <div class="chip"><span>Tovar summasi</span><b>${fmt(goodsTotal)}</b></div>
        <div class="chip"><span>Boshlang'ich to'lov</span><b>${fmt(Number(sale.installmentDown ?? 0))}</b></div>
        <div class="chip"><span>Ustama ${Number(sale.installmentMarkupPct ?? 0)}%</span><b>${fmt(Number(sale.installmentMarkup ?? 0))}</b></div>
        <div class="chip"><span>Muddat</span><b>${sale.installmentMonths} oy</b></div>
        <div class="chip main"><span>Jami to'lanadi</span><b>${fmt(state.total)}</b></div>
      </div>
      <div class="words">${esc(amountInWords(Math.round(state.total)))} so'm</div>
      <h3 class="sec" style="margin-top:5mm">To'lov grafigi</h3>
      <table class="items"><thead><tr><th style="width:8%">Oy</th><th style="width:13%">Sana</th><th style="width:15%">To'lov</th>
        <th style="width:15%">To'landi</th><th style="width:15%">Qoldi</th><th style="width:14%">Holat</th><th>Kassir imzosi</th></tr></thead>
        <tbody>${sched}</tbody>
        <tfoot><tr><td colspan="2">JAMI</td><td class="r">${fmt(state.total)}</td><td class="r">${fmt(state.paid)}</td>
          <td class="r">${fmt(state.remaining)}</td><td colspan="2"></td></tr></tfoot></table>
      <div class="terms">Xaridor yuqoridagi tovarlarni to'liq qabul qilib oldi va to'lovlarni <b>grafikda ko'rsatilgan sanalarda</b>
        amalga oshirish majburiyatini oladi. To'lov kechiktirilsa, sotuvchi qolgan summani talab qilish huquqiga ega.</div>
      <div class="sign">
        <div><div class="line"></div><div class="cap">Sotuvchi — F.I.O., imzo, muhr</div></div>
        <div><div class="line"></div><div class="cap">Xaridor — ${esc(c.name || 'F.I.O.')}, imzo</div></div>
      </div>
      <div class="foot"><span>Holat ${formatUzDate(new Date())} kuniga</span><span>${esc(sale.warehouse?.name || '')}</span></div>`
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(printPage(`Rassrochka grafigi ${sale.documentNumber}`, body))
  } catch (err) { next(err) }
}

export async function exportInstallmentsXlsx(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { rows, summary } = await loadList(req)
    const { wb, ws } = newWorkbook('Rassrochka')
    ws.columns = [
      { header: 'Sotuv №', key: 'doc', width: 14 },
      { header: 'Sana', key: 'date', width: 12 },
      { header: 'Mijoz', key: 'customer', width: 28 },
      { header: 'Telefon', key: 'phone', width: 16 },
      { header: 'Oylar', key: 'months', width: 8 },
      { header: "To'langan oylar", key: 'paidMonths', width: 10 },
      { header: 'Jami', key: 'total', width: 15 },
      { header: "To'langan", key: 'paid', width: 15 },
      { header: 'Qoldiq', key: 'remaining', width: 15 },
      { header: "Muddati o'tgan", key: 'overdue', width: 15 },
      { header: 'Kechikish, kun', key: 'days', width: 10 },
      { header: "Keyingi to'lov", key: 'nextDate', width: 13 },
      { header: 'Keyingi summa', key: 'nextAmount', width: 14 },
    ]
    for (const r of rows as any[]) {
      ws.addRow({
        doc: r.documentNumber, date: formatUzDate(r.createdAt), customer: r.customer?.name || '', phone: r.customer?.phone || '',
        months: r.months, paidMonths: r.paidMonths, total: r.total, paid: r.paid, remaining: r.remaining,
        overdue: r.overdueAmount || '', days: r.overdueDays || '',
        nextDate: r.next ? dayLabel(r.next.dueDate) : 'Yopilgan', nextAmount: r.next?.amount ?? '',
      })
    }
    ws.addRow({})
    ws.addRow({ customer: `Faol: ${summary.activeCount} ta`, remaining: summary.outstanding, overdue: summary.overdueAmount }).font = { bold: true }
    for (const k of ['total', 'paid', 'remaining', 'overdue', 'nextAmount']) ws.getColumn(k).numFmt = '#,##0'
    styleWorksheet(ws)
    await sendWorkbook(wb, 'rassrochka.xlsx', res)
  } catch (err) { next(err) }
}

/**
 * Rassrochkaga o'tkazish uchun nomzodlar: mijozli, bekor qilinmagan, rassrochka bo'lmagan
 * qarz/perechisleniya sotuvlari, qoldig'i bor (to'liq to'langanlari ko'rsatilmaydi).
 */
export async function listInstallmentCandidates(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    const search = String((req.query as any).search || '').trim()
    const sales = await (prisma as any).savdoSale.findMany({
      where: {
        orgId: actor.orgId, status: 'completed', installmentMonths: null, customerId: { not: null },
        saleType: { not: 'pos' }, paymentType: { in: ['credit', 'transfer'] },
        ...(search && {
          OR: [
            { documentNumber: { contains: search, mode: 'insensitive' } },
            { customer: { name: { contains: search, mode: 'insensitive' } } },
            { customer: { phone: { contains: search } } },
          ],
        }),
      },
      select: {
        id: true, documentNumber: true, createdAt: true, totalAmount: true, paymentType: true, dueDate: true,
        customer: { select: { id: true, name: true, phone: true } },
        payments: { where: { cancelled: false }, select: { amount: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    })
    const rows = sales.map((s: any) => {
      const paid = Math.round(s.payments.reduce((a: number, p: any) => a + Number(p.amount), 0) * 100) / 100
      return {
        id: s.id, documentNumber: s.documentNumber, createdAt: s.createdAt, customer: s.customer, paymentType: s.paymentType,
        dueDate: s.dueDate, total: Number(s.totalAmount), paid, balance: Math.round((Number(s.totalAmount) - paid) * 100) / 100,
      }
    }).filter((r: any) => r.balance > 0)
    res.json({ success: true, data: rows })
  } catch (err) { next(err) }
}

export async function convertToInstallmentHandler(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    const actorId = await ensureSavdoActor(actor)
    const b = req.body || {}
    const result = await convertSaleToInstallment({
      orgId: actor.orgId, saleId: req.params.id, actorId, reason: b.reason ?? null,
      terms: { months: b.months, downPayment: b.downPayment, markupPct: b.markupPct, firstDue: b.firstDue },
    })
    res.json({ success: true, data: result, message: "Sotuv rassrochkaga o'tkazildi" })
  } catch (err: any) {
    if (err instanceof SavdoError) { res.status(err.statusCode).json({ success: false, error: err.message, code: err.code }); return }
    next(err)
  }
}
