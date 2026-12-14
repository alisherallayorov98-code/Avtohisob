// Savdo — tovar harakati kartochkasi: bitta mahsulot bo'yicha kirim → ko'chirish → sotuv → inventarizatsiya,
// har qadamdan keyingi qoldiq bilan (lib/productMovements.ts). Tizimdagi qoldiq bilan solishtiriladi:
// farq bo'lsa — ma'lumotda nomuvofiqlik bor (signal).

import { Response, NextFunction } from 'express'
import { formatUzDateTime } from '../../../lib/dateFormat'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { savdoDateRange } from '../lib/dateRange'
import { qn } from '../lib/qty'
import { newWorkbook, styleWorksheet, sendWorkbook } from '../lib/xlsx'
import { buildMovementCard, MovementEvent } from '../lib/productMovements'

const TRANSFER_IN = /^Omborlararo ko'chirish \(/
const TRANSFER_BACK = /^Omborlararo ko'chirish bekor qilindi \(/
const INVENTORY_SURPLUS = /^Inventarizatsiya ortiqchasi/

async function loadCard(req: SavdoRequest) {
  const { orgId } = req.savdoUser!
  const q = req.query as Record<string, string>
  const product = await (prisma as any).savdoProduct.findUnique({
    where: { id: req.params.id }, select: { id: true, orgId: true, name: true, sku: true, unit: true },
  })
  if (!product || product.orgId !== orgId) return null
  const wh = q.warehouseId || null
  if (wh) {
    const w = await (prisma as any).savdoWarehouse.findUnique({ where: { id: wh }, select: { orgId: true } })
    if (!w || w.orgId !== orgId) return null
  }
  const pid = product.id

  const [purchases, saleLines, transfers, countLines, stocks, warehouses] = await Promise.all([
    (prisma as any).savdoPurchase.findMany({
      where: { orgId, productId: pid, ...(wh && { warehouseId: wh }) },
      select: {
        quantity: true, status: true, notes: true, createdAt: true, cancelledAt: true, warehouseId: true, docId: true, invoiceNumber: true,
        supplier: { select: { name: true } }, doc: { select: { number: true } },
      },
    }),
    (prisma as any).savdoSaleLine.findMany({
      where: { productId: pid, sale: { orgId, ...(wh && { warehouseId: wh }) } },
      select: {
        quantity: true,
        sale: { select: { id: true, documentNumber: true, status: true, createdAt: true, cancelledAt: true, warehouseId: true, customer: { select: { name: true } } } },
      },
    }),
    (prisma as any).savdoTransfer.findMany({
      where: { orgId, productId: pid, ...(wh && { fromWarehouseId: wh }) },
      select: { quantity: true, createdAt: true, fromWarehouseId: true, toWarehouse: { select: { name: true } } },
    }),
    (prisma as any).savdoInventoryCountLine.findMany({
      where: { productId: pid, count: { orgId, status: 'confirmed', ...(wh && { warehouseId: wh }) } },
      select: { diffQty: true, count: { select: { countedAt: true, warehouseId: true } } },
    }),
    (prisma as any).savdoStock.findMany({ where: { productId: pid, ...(wh && { warehouseId: wh }) }, select: { quantityOnHand: true } }),
    (prisma as any).savdoWarehouse.findMany({ where: { orgId }, select: { id: true, name: true } }),
  ])

  const events: MovementEvent[] = []
  for (const p of purchases) {
    const note = String(p.notes || '')
    if (INVENTORY_SURPLUS.test(note)) continue // inventarizatsiya qatoridan olinadi
    const q3 = qn(p.quantity)
    const isIn = TRANSFER_IN.test(note) && !TRANSFER_BACK.test(note)
    const isBack = TRANSFER_BACK.test(note)
    const doc = p.doc?.number || p.invoiceNumber || (isIn || isBack ? "Ko'chirish" : 'Kirim')
    const base = { warehouseId: p.warehouseId, doc, party: p.supplier?.name ?? null, ref: p.docId ? { kind: 'purchase_doc' as const, id: p.docId } : null }
    events.push({ ...base, at: p.createdAt, type: isBack ? 'transfer_back' : isIn ? 'transfer_in' : 'purchase', qty: q3 })
    if (p.status !== 'completed') {
      events.push({ ...base, at: p.cancelledAt || p.createdAt, type: isIn ? 'transfer_in_cancel' : 'purchase_cancel', qty: -q3 })
    }
  }
  for (const l of saleLines) {
    const s = l.sale
    const base = { warehouseId: s.warehouseId, doc: s.documentNumber, party: s.customer?.name ?? null, ref: { kind: 'sale' as const, id: s.id } }
    events.push({ ...base, at: s.createdAt, type: 'sale', qty: -qn(l.quantity) })
    if (s.status === 'cancelled') events.push({ ...base, at: s.cancelledAt || s.createdAt, type: 'sale_cancel', qty: qn(l.quantity) })
  }
  for (const t of transfers) {
    events.push({ at: t.createdAt, type: 'transfer_out', qty: -qn(t.quantity), doc: "Ko'chirish", party: t.toWarehouse?.name ?? null, warehouseId: t.fromWarehouseId })
  }
  for (const c of countLines) {
    const d = qn(c.diffQty)
    if (d !== 0) events.push({ at: c.count.countedAt, type: 'inventory', qty: d, doc: 'Inventarizatsiya', warehouseId: c.count.warehouseId })
  }

  const range = savdoDateRange(q.from, q.to)
  const card = buildMovementCard(events, range?.gte ?? null, range?.lte ?? null)
  const allTime = buildMovementCard(events)
  const systemQty = Math.round(stocks.reduce((a: number, s: any) => a + qn(s.quantityOnHand), 0) * 1000) / 1000
  const whMap = new Map<string, string>(warehouses.map((w: any) => [w.id, w.name]))
  return {
    product: { id: product.id, name: product.name, sku: product.sku, unit: product.unit },
    ...card,
    rows: card.rows.map(r => ({ ...r, warehouseName: whMap.get(r.warehouseId) ?? '' })).reverse(),
    systemQty,
    /** Harakatlardan chiqqan qoldiq tizimdagidan farq qilsa — nomuvofiqlik (eski/qo'lda tuzatilgan ma'lumot) */
    mismatch: Math.round((allTime.closing - systemQty) * 1000) / 1000,
  }
}

export async function getProductMovements(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const card = await loadCard(req)
    if (!card) { res.status(404).json({ success: false, error: 'Mahsulot topilmadi' }); return }
    res.json({ success: true, data: card })
  } catch (err) { next(err) }
}

export async function exportProductMovementsXlsx(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const card = await loadCard(req)
    if (!card) { res.status(404).json({ success: false, error: 'Mahsulot topilmadi' }); return }
    const { wb, ws } = newWorkbook('Tovar harakati')
    ws.columns = [
      { header: 'Sana', key: 'at', width: 18 },
      { header: 'Harakat', key: 'label', width: 30 },
      { header: 'Hujjat', key: 'doc', width: 16 },
      { header: 'Kontragent', key: 'party', width: 24 },
      { header: 'Ombor', key: 'wh', width: 18 },
      { header: 'Kirdi', key: 'in', width: 10 },
      { header: 'Chiqdi', key: 'out', width: 10 },
      { header: 'Qoldiq', key: 'bal', width: 10 },
    ]
    ws.addRow({ label: `Boshlang'ich qoldiq — ${card.product.name} (${card.product.sku})`, bal: card.opening })
    for (const r of [...card.rows].reverse()) {
      ws.addRow({
        at: formatUzDateTime(new Date(r.at)), label: r.label, doc: r.doc, party: r.party || '', wh: r.warehouseName,
        in: r.qty > 0 ? r.qty : '', out: r.qty < 0 ? -r.qty : '', bal: r.balance,
      })
    }
    ws.addRow({ label: 'JAMI / yakuniy qoldiq', in: card.inQty, out: card.outQty, bal: card.closing }).font = { bold: true }
    styleWorksheet(ws)
    await sendWorkbook(wb, `tovar-harakati-${card.product.sku}.xlsx`, res)
  } catch (err) { next(err) }
}
