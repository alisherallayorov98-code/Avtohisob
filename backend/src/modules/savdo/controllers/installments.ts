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
      <td class="r"><b>${fmt(row.amount)}</b></td><td class="r">${row.paid ? fmt(row.paid) : '—'}</td>
      <td class="r">${row.remaining ? fmt(row.remaining) : '—'}</td>
      <td class="c ${row.status === 'overdue' ? 'st-overdue' : row.status === 'paid' ? 'st-paid' : ''}">${STATUS_LABEL[row.status]}</td><td></td></tr>`).join('')
    const goodsTotal = Number(sale.totalAmount) - Number(sale.installmentMarkup ?? 0)
    const down = Number(sale.installmentDown ?? 0)
    const markup = Number(sale.installmentMarkup ?? 0)
    const firstMonth = state.rows.find(row => row.no > 0)
    const monthly = firstMonth ? firstMonth.amount : 0
    const s: any = settings || {}
    const reqParts: string[] = []
    if (s.stir) reqParts.push(`STIR ${esc(s.stir)}`)
    if (s.address) reqParts.push(esc(s.address))
    if (s.phone) reqParts.push(`tel. ${esc(s.phone)}`)
    const sellerLine = reqParts.join(' · ')
    const contract = c.contractNumber
      ? `Shartnoma № ${esc(c.contractNumber)}${c.contractDate ? ` (${formatUzDate(c.contractDate)})` : ''} · sotuv № ${esc(sale.documentNumber)}`
      : `Sotuv № ${esc(sale.documentNumber)}, ${formatUzDate(sale.createdAt)}`
    const body = `
      <div class="f-top">
        <div><div class="org">${esc(s.companyName || 'Sotuvchi')}</div>${sellerLine ? `<div class="req">${sellerLine}</div>` : ''}</div>
        <div class="docno">Hujjat<b>№ ${esc(sale.documentNumber)}</b>${formatUzDate(sale.createdAt)}</div>
      </div>
      <div class="f-title"><h1>Muddatli to'lov grafigi</h1><div>${contract} — muddatli to'lov (rassrochka) shartlariga ilova</div></div>
      <div class="f-parties">
        <div><h4>Sotuvchi</h4><table class="info">${sellerRows(settings, esc, 'Nomi')}</table></div>
        <div><h4>Xaridor</h4><table class="info">
          <tr><td class="k">Nomi</td><td class="v">${esc(c.name || '—')}</td></tr>
          ${c.stir ? `<tr><td class="k">STIR</td><td class="v">${esc(c.stir)}</td></tr>` : ''}
          ${c.address ? `<tr><td class="k">Manzil</td><td class="v">${esc(c.address)}</td></tr>` : ''}
          ${c.phone ? `<tr><td class="k">Telefon</td><td class="v">${esc(c.phone)}</td></tr>` : ''}
          ${c.bankAccount ? `<tr><td class="k">H/r</td><td class="v">${esc(c.bankAccount)} ${esc(c.bankName || '')}</td></tr>` : ''}
          ${c.mfo ? `<tr><td class="k">MFO</td><td class="v">${esc(c.mfo)}</td></tr>` : ''}
          ${c.director ? `<tr><td class="k">Rahbar</td><td class="v">${esc(c.director)}</td></tr>` : ''}
        </table></div>
      </div>
      <h3 class="sec">1. Tovarlar</h3>
      <table class="items"><thead><tr><th style="width:5%">№</th><th>Nomi</th><th style="width:8%">Birlik</th>
        <th style="width:10%">Miqdor</th><th style="width:15%">Narx, so'm</th><th style="width:17%">Summa, so'm</th></tr></thead>
        <tbody>${goods}</tbody>
        <tfoot><tr><td colspan="5">Jami tovar summasi</td><td class="r">${fmt(goodsTotal)}</td></tr></tfoot></table>
      <table class="calc">
        <tr><td>Tovar summasi</td><td class="r">${fmt(goodsTotal)} so'm</td></tr>
        <tr><td>Boshlang'ich to'lov</td><td class="r">${fmt(down)} so'm</td></tr>
        <tr><td>Ustama (${Number(sale.installmentMarkupPct ?? 0)}%)</td><td class="r">${fmt(markup)} so'm</td></tr>
        <tr><td>Muddat</td><td class="r">${sale.installmentMonths} oy</td></tr>
        ${monthly ? `<tr><td>Oylik to'lov</td><td class="r">${fmt(monthly)} so'm</td></tr>` : ''}
        <tr class="total"><td>JAMI TO'LANADI</td><td class="r">${fmt(state.total)} so'm</td></tr>
      </table>
      <div class="words">(${esc(amountInWords(Math.round(state.total)))} so'm)</div>
      <h3 class="sec">2. To'lov jadvali</h3>
      <table class="items"><thead><tr><th style="width:8%">Oy</th><th style="width:13%">Muddat</th><th style="width:15%">To'lov, so'm</th>
        <th style="width:15%">To'landi, so'm</th><th style="width:15%">Qoldiq, so'm</th><th style="width:14%">Holat</th><th>Kassir imzosi</th></tr></thead>
        <tbody>${sched}</tbody>
        <tfoot><tr><td colspan="2">JAMI</td><td class="r">${fmt(state.total)}</td><td class="r">${fmt(state.paid)}</td>
          <td class="r">${fmt(state.remaining)}</td><td colspan="2"></td></tr></tfoot></table>
      <h3 class="sec">3. Shartlar</h3>
      <ol class="f-terms">
        <li>Xaridor yuqoridagi tovarlarni to'liq va sifatli holda qabul qilib oldi, miqdor va sifat bo'yicha e'tirozi yo'q.</li>
        <li>Xaridor to'lovlarni ushbu jadvalda ko'rsatilgan muddatlarda, belgilangan summada amalga oshirish majburiyatini oladi.</li>
        <li>To'lov muddati o'tkazib yuborilgan taqdirda sotuvchi qolgan to'lanmagan summani muddatidan oldin to'liq talab qilish huquqiga ega.</li>
        <li>Qisman to'lovlar eng eski muddatdagi to'lovni yopishga yo'naltiriladi.</li>
      </ol>
      <div class="f-sign">
        <div><h4>Sotuvchi</h4><div class="nm">${esc(s.companyName || '')}</div>
          <div class="ln"><span></span><em>/ ${esc(s.director || '')} /</em></div><div class="cap">imzo, F.I.Sh. · M.O'.</div></div>
        <div><h4>Xaridor</h4><div class="nm">${esc(c.name || '')}</div>
          <div class="ln"><span></span><em>/ ${esc(c.director || '')} /</em></div><div class="cap">imzo, F.I.Sh.${c.isLegal ? " · M.O'." : ''}</div></div>
      </div>
      <div class="foot"><span>Holat ${formatUzDate(new Date())} kuni bo'yicha</span><span>${esc(sale.warehouse?.name || '')}</span></div>`
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(printPage(`To'lov grafigi ${sale.documentNumber}`, body, { theme: 'formal' }))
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
