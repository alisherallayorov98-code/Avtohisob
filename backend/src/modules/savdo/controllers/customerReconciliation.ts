// Savdo — mijoz bilan AKT-SVERKA: davr bo'yicha sotuvlar (debet) va to'lovlar (kredit),
// boshlang'ich/yakuniy qoldiq. JSON, A4 chop etish (ikki tomon imzosi) va Excel.
// Hisob — lib/savdoReconciliation.ts (pure). Bekor qilingan yozuvlar kiritilmaydi.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { formatUzDate } from '../../../lib/dateFormat'
import { SavdoRequest } from '../middleware/savdoAuth'
import { savdoDateRange } from '../lib/dateRange'
import { buildReconciliation, ReconEvent } from '../lib/savdoReconciliation'
import { printPage, sellerRows } from '../lib/printLayout'
import { newWorkbook, styleWorksheet, sendWorkbook } from '../lib/xlsx'
import { esc, amountInWords } from './receiptPrint'

const METHOD: Record<string, string> = { cash: 'naqd', card: 'karta', bank: 'bank' }
const fmt = (n: number): string => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })

async function loadRecon(req: SavdoRequest) {
  const { orgId } = req.savdoUser!
  const customer = await (prisma as any).savdoCustomer.findUnique({ where: { id: req.params.id } })
  if (!customer || customer.orgId !== orgId) return null
  const q = req.query as Record<string, string>
  const range = savdoDateRange(q.from, q.to)
  const lte = range?.lte
  const [sales, payments] = await Promise.all([
    (prisma as any).savdoSale.findMany({
      where: { orgId, customerId: customer.id, status: 'completed', ...(lte && { createdAt: { lte } }) },
      select: { createdAt: true, documentNumber: true, totalAmount: true, installmentMonths: true },
    }),
    (prisma as any).savdoPayment.findMany({
      where: { orgId, customerId: customer.id, cancelled: false, ...(lte && { paidAt: { lte } }) },
      select: { paidAt: true, amount: true, method: true, note: true, sale: { select: { documentNumber: true } } },
    }),
  ])
  const events: ReconEvent[] = [
    ...sales.map((s: any) => ({
      at: s.createdAt, kind: 'sale' as const, doc: s.documentNumber, amount: Number(s.totalAmount),
      note: s.installmentMonths ? `Sotuv (rassrochka ${s.installmentMonths} oy)` : 'Sotuv',
    })),
    ...payments.map((p: any) => ({
      at: p.paidAt, kind: 'payment' as const, doc: p.sale?.documentNumber ?? '', amount: Number(p.amount),
      note: `To'lov (${METHOD[p.method] || p.method})${p.sale?.documentNumber ? '' : ' — avans'}`,
    })),
  ]
  const r = buildReconciliation(events, range?.gte ?? null, lte ?? null)
  return { customer, from: range?.gte ?? null, to: lte ?? new Date(), ...r }
}

export async function getReconciliation(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await loadRecon(req)
    if (!r) { res.status(404).json({ success: false, error: 'Mijoz topilmadi' }); return }
    const { customer, ...rest } = r
    res.json({ success: true, data: { customer: { id: customer.id, name: customer.name }, ...rest } })
  } catch (err) { next(err) }
}

function conclusion(closing: number, customerName: string, company: string, date: Date): string {
  const abs = Math.abs(Math.round(closing))
  if (abs === 0) return `${formatUzDate(date)} holatiga tomonlar o'rtasida o'zaro qarzdorlik <b>yo'q</b>.`
  return closing > 0
    ? `${formatUzDate(date)} holatiga <b>${esc(customerName)}</b>ning <b>${esc(company)}</b> oldidagi qarzi <b>${fmt(abs)} so'm</b> (${esc(amountInWords(abs))} so'm).`
    : `${formatUzDate(date)} holatiga <b>${esc(company)}</b>ning <b>${esc(customerName)}</b> oldidagi qarzi (avans) <b>${fmt(abs)} so'm</b> (${esc(amountInWords(abs))} so'm).`
}

export async function printReconciliation(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await loadRecon(req)
    if (!r) { res.status(404).json({ success: false, error: 'Mijoz topilmadi' }); return }
    const settings = await (prisma as any).savdoOrgSettings.findUnique({ where: { orgId: req.savdoUser!.orgId } })
    const company = settings?.companyName || 'Sotuvchi'
    const c = r.customer
    const period = `${r.from ? formatUzDate(r.from) : 'boshidan'} — ${formatUzDate(r.to)}`
    const rows = r.rows.map(x => `<tr><td class="c">${formatUzDate(x.at)}</td><td>${esc(x.note)}</td><td class="c">${esc(x.doc)}</td>
      <td class="r">${x.debit ? fmt(x.debit) : ''}</td><td class="r">${x.credit ? fmt(x.credit) : ''}</td><td class="r">${fmt(x.balance)}</td></tr>`).join('')
    const body = `
      <h1>O'ZARO HISOB-KITOBLARNI SOLISHTIRISH DALOLATNOMASI</h1>
      <div class="sub">Davr: ${period}</div>
      <div class="parties">
        <div class="party"><table class="info">${sellerRows(settings, esc)}</table></div>
        <div class="party"><table class="info">
          <tr><td class="k">Xaridor</td><td class="v">${esc(c.name)}</td></tr>
          ${c.stir ? `<tr><td class="k">STIR</td><td class="v">${esc(c.stir)}</td></tr>` : ''}
          ${c.address ? `<tr><td class="k">Manzil</td><td class="v">${esc(c.address)}</td></tr>` : ''}
          ${c.phone ? `<tr><td class="k">Telefon</td><td class="v">${esc(c.phone)}</td></tr>` : ''}
          ${c.contractNumber ? `<tr><td class="k">Shartnoma</td><td class="v">№ ${esc(c.contractNumber)}${c.contractDate ? ` (${formatUzDate(c.contractDate)})` : ''}</td></tr>` : ''}
        </table></div>
      </div>
      <table class="items"><thead><tr><th style="width:12%">Sana</th><th>Mazmun</th><th style="width:13%">Hujjat</th>
        <th style="width:14%">Debet (sotildi)</th><th style="width:14%">Kredit (to'landi)</th><th style="width:14%">Qoldiq</th></tr></thead>
        <tbody>
          <tr><td colspan="5"><b>Boshlang'ich qoldiq</b></td><td class="r"><b>${fmt(r.opening)}</b></td></tr>
          ${rows || '<tr><td colspan="6" class="c muted">Davrda harakat yo\'q</td></tr>'}
        </tbody>
        <tfoot><tr><td colspan="3">Davr aylanmasi</td><td class="r">${fmt(r.debit)}</td><td class="r">${fmt(r.credit)}</td><td></td></tr>
          <tr><td colspan="5">Yakuniy qoldiq</td><td class="r">${fmt(r.closing)}</td></tr></tfoot></table>
      <div class="terms">Qoldiq musbat — xaridorning qarzi, manfiy — xaridorning avansi.<br>${conclusion(r.closing, c.name, company, r.to)}</div>
      <div class="sign">
        <div><b>${esc(company)}</b><div class="line"></div><div class="cap">Rahbar / bosh hisobchi — imzo, muhr</div></div>
        <div><b>${esc(c.name)}</b><div class="line"></div><div class="cap">${esc(c.director || 'Rahbar')} — imzo, muhr</div></div>
      </div>`
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(printPage(`Akt-sverka — ${c.name}`, body))
  } catch (err) { next(err) }
}

export async function exportReconciliationXlsx(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = await loadRecon(req)
    if (!r) { res.status(404).json({ success: false, error: 'Mijoz topilmadi' }); return }
    const { wb, ws } = newWorkbook('Akt-sverka')
    ws.columns = [
      { header: 'Sana', key: 'date', width: 12 },
      { header: 'Mazmun', key: 'note', width: 34 },
      { header: 'Hujjat', key: 'doc', width: 14 },
      { header: 'Debet (sotildi)', key: 'debit', width: 16 },
      { header: "Kredit (to'landi)", key: 'credit', width: 16 },
      { header: 'Qoldiq', key: 'balance', width: 16 },
    ]
    ws.addRow({ note: `Boshlang'ich qoldiq — ${r.customer.name}`, balance: r.opening }).font = { bold: true }
    for (const x of r.rows) {
      ws.addRow({ date: formatUzDate(x.at), note: x.note, doc: x.doc, debit: x.debit || '', credit: x.credit || '', balance: x.balance })
    }
    ws.addRow({ note: 'Davr aylanmasi / yakuniy qoldiq', debit: r.debit, credit: r.credit, balance: r.closing }).font = { bold: true }
    for (const k of ['debit', 'credit', 'balance']) ws.getColumn(k).numFmt = '#,##0.##'
    styleWorksheet(ws)
    await sendWorkbook(wb, 'akt-sverka.xlsx', res)
  } catch (err) { next(err) }
}
