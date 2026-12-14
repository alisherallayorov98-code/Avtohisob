// Savdo — YUKLASH (topshirish-qabul qilish) DALOLATNOMASI: haydovchi yo'lga chiqishdan oldin
// ortilgan tovar (shina) nomi va miqdorini tekshirib, qog'ozda imzolaydi. Narx/summa
// ko'rsatilmaydi — haydovchiga kerak emas. Haydovchi ma'lumoti saqlanmaydi (so'rov parametri),
// bir varaqda 2 nusxa: biri korxonada, biri haydovchida.

import { Response, NextFunction } from 'express'
import { formatUzDate } from '../../../lib/dateFormat'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { ownerScopeFilter } from '../lib/savdoPermissions'
import { qn } from '../lib/qty'
import { printPage } from '../lib/printLayout'
import { esc } from './receiptPrint'

const clip = (v: unknown, n: number): string => String(v ?? '').trim().slice(0, n)

export async function printLoadingAct(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    const sale = await (prisma as any).savdoSale.findUnique({
      where: { id: req.params.id },
      include: {
        customer: { select: { name: true, phone: true, address: true } },
        warehouse: { select: { name: true } },
        lines: { include: { product: { select: { name: true, sku: true, unit: true } } } },
      },
    })
    const scope = ownerScopeFilter(actor.role, 'sales.viewAll', 'soldById', actor.id)
    if (!sale || sale.orgId !== actor.orgId || (scope && sale.soldById !== actor.id)) {
      res.status(404).json({ success: false, error: 'Sotuv topilmadi' })
      return
    }
    if (sale.status === 'cancelled') {
      res.status(400).json({ success: false, error: 'Bekor qilingan sotuvga dalolatnoma chiqarilmaydi' })
      return
    }
    const settings = await (prisma as any).savdoOrgSettings.findUnique({ where: { orgId: actor.orgId } })
    const q = req.query as Record<string, string>
    const driver = clip(q.driver, 120)
    const plate = clip(q.plate, 30).toUpperCase()
    const phone = clip(q.phone, 30)
    const dest = clip(q.destination, 160) || sale.customer?.address || ''
    const n3 = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
    const totalQty = sale.lines.reduce((s: number, l: any) => s + qn(l.quantity), 0)
    const now = new Date()
    const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' })

    const rows = sale.lines.map((l: any, i: number) => `<tr>
      <td class="c">${i + 1}</td><td>${esc(l.product.name)}</td><td class="c">${esc(l.product.sku)}</td>
      <td class="c">${esc(l.product.unit)}</td><td class="r"><b>${n3(qn(l.quantity))}</b></td>
      <td class="c" style="font-size:13pt">☐</td></tr>`).join('')

    const blank = (v: string) => v ? `<b>${esc(v)}</b>` : '<span style="display:inline-block;min-width:45mm;border-bottom:1px solid #a8a29e">&nbsp;</span>'

    const copy = (label: string) => `
      <div style="page-break-inside:avoid;margin-bottom:6mm">
      <div class="head"><h1 style="font-size:13pt">YUKLASH DALOLATNOMASI</h1>
        <div class="no">${label}<b>№ ${esc(sale.documentNumber)}</b>${formatUzDate(now)} · ${time}</div></div>
      <div class="meta" style="grid-template-columns:repeat(3,1fr)">
        <div><span>Topshiruvchi</span><b>${esc(settings?.companyName || '—')}</b></div>
        <div><span>Ombor</span><b>${esc(sale.warehouse.name)}</b></div>
        <div><span>Xaridor</span><b>${esc(sale.customer?.name || "Ko'chadan mijoz")}</b></div>
        <div><span>Haydovchi (F.I.O.)</span>${blank(driver)}</div>
        <div><span>Avtomobil raqami</span>${blank(plate)}</div>
        <div><span>Telefon</span>${blank(phone)}</div>
        ${dest ? `<div style="grid-column:span 3"><span>Manzil</span><b>${esc(dest)}</b></div>` : ''}
      </div>
      <table class="items"><thead><tr><th style="width:5%">№</th><th>Tovar nomi</th><th style="width:14%">Artikul</th>
        <th style="width:8%">Birlik</th><th style="width:12%">Miqdor</th><th style="width:9%">Tekshirildi</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td colspan="4">JAMI ortildi</td><td class="r">${n3(totalQty)}</td><td></td></tr></tfoot></table>
      <div class="terms">Men, haydovchi, yuqorida ko'rsatilgan tovarlarni <b>nomi, miqdori va butligi</b> bo'yicha sanab,
        to'liq qabul qilib oldim. Tashqi ko'rinishi va soni bo'yicha e'tirozim yo'q. Yo'lda tovarning saqlanishi uchun javobgarman.</div>
      <div class="sign">
        <div><div class="line"></div><div class="cap">Topshirdi (omborchi) — F.I.O., imzo</div></div>
        <div><div class="line"></div><div class="cap">Qabul qildi (haydovchi)${driver ? ` — ${esc(driver)}` : ' — F.I.O.'}, imzo</div></div>
      </div></div>`

    const body = `${copy('1-nusxa · korxona')}<div style="border-top:1.5px dashed #a8a29e;margin:4mm 0 6mm"></div>${copy('2-nusxa · haydovchi')}`
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(printPage(`Yuklash dalolatnomasi ${sale.documentNumber}`, body))
  } catch (err) { next(err) }
}
