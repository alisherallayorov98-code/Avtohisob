// Buxgalteriya / ETTN — Didox'da bekor qilingan TTY'lar: raqami fakturaning ttyVoidNumbers'iga o'tadi, qamrovga sanalmaydi
// (Didox arxivida holat yo'q — keyingi arxivda ko'rinsa ham "yozilgan" bo'lib qaytmaydi), yangi TTY'ga shu raqam berilmaydi.

import { Response, NextFunction } from 'express'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num } from '../lib/buxCommon'
import { ttyNoKey } from '../lib/invoiceTtyMatch'
import { voidCover } from '../lib/ttyDuplicate'
import { withOrgLock } from './orgLock'

/** O'chirilayotgan reyslardan Didox'da rad/bekor bo'lganlari — raqami fakturada "bekor" deb qoladi (withOrgLock ichida) */
export async function voidDeletedTrips(tx: any, orgId: string, trips: any[]): Promise<void> {
  const rejected = trips.filter(t => t.didoxStatus === 'rejected')
  if (!rejected.length) return
  const invs = await tx.buxInvoice.findMany({ where: { orgId, id: { in: [...new Set(rejected.map(t => t.invoiceId))] } } })
  for (const inv of invs) {
    const mine = rejected.filter(t => t.invoiceId === inv.id)
    const seen = new Set((Array.isArray(inv.ttyNumbers) ? inv.ttyNumbers : []).map((n: any) => ttyNoKey(String(n))))
    const gone = mine.filter(t => seen.has(ttyNoKey(t.ttnNumber))).reduce((s, t) => s + num(t.quantity), 0)
    const c = voidCover({ quantity: num(inv.quantity), ttyNumbers: inv.ttyNumbers, ttyVoidNumbers: inv.ttyVoidNumbers }, mine.map(t => t.ttnNumber), num(inv.ttyQty) - gone)
    // Arxiv bilan hech solishtirilmagan faktura "TTY yozilmagan" bo'lib qolmasin — faqat raqam eslab qolinadi
    await tx.buxInvoice.update({ where: { id: inv.id }, data: inv.ttyStatus ? c : { ttyVoidNumbers: c.ttyVoidNumbers } })
  }
}

/** POST /invoices/:id/tty-void { numbers, note, remainingQty? } — Didox'ning o'zida bekor qilingan, saytda reysi yo'q TTY'lar */
export async function voidDidoxTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, id: userId, name: userName } = req.buxUser!
    const numbers: string[] = Array.isArray(req.body?.numbers) ? [...new Set<string>(req.body.numbers.map(String))] : []
    const note = String(req.body?.note || '').trim().slice(0, 300)
    if (!numbers.length) throw new BuxError('Bekor qilingan TTY raqamini belgilang')
    if (note.length < 3) throw new BuxError('Izoh yozing (masalan: "mijoz qaytardi, Didox\'da bekor qilindi")')
    await withOrgLock(orgId, async (tx: any) => {
      const inv = await tx.buxInvoice.findFirst({ where: { orgId, id: req.params.id } })
      if (!inv) throw new BuxError('Faktura topilmadi', 404)
      const trips = await tx.buxTrip.findMany({ where: { orgId, invoiceId: inv.id } })
      const own = new Map<string, any>(trips.map((t: any) => [ttyNoKey(t.ttnNumber), t]))
      const known = new Set((Array.isArray(inv.ttyNumbers) ? inv.ttyNumbers : []).map((n: any) => ttyNoKey(String(n))))
      const bad = numbers.find(n => !known.has(ttyNoKey(n)) || own.has(ttyNoKey(n)))
      if (bad) throw new BuxError(own.has(ttyNoKey(bad)) ? `${bad} saytda yaratilgan TTY — uni "TTY nazorati"da belgilang` : `${bad} raqamli TTY bu fakturada yo'q — sahifani yangilang`, 409)
      const gone = new Set(numbers.map(ttyNoKey))
      const left = [...known].filter(n => !gone.has(n as string)) as string[]
      const ownQty = left.reduce((s, n) => s + (own.has(n) ? num(own.get(n).quantity) : 0), 0)
      let rest = 0
      if (left.some(n => !own.has(n))) {
        rest = num(String(req.body?.remainingQty ?? '').replace(',', '.'))
        if (!(rest > 0) || rest > num(inv.quantity)) throw new BuxError("Didox'da qolgan TTY'lar jami necha tonna — kiriting")
      }
      const c = voidCover({ quantity: num(inv.quantity), ttyNumbers: inv.ttyNumbers, ttyVoidNumbers: inv.ttyVoidNumbers }, numbers, ownQty + rest)
      await tx.buxInvoice.update({ where: { id: inv.id }, data: { ...c, ...(trips.length || c.ttyStatus === 'full' ? {} : { written: false, writtenAt: null }) } })
      await tx.buxAuditLog.create({ data: { orgId, userId, userName, action: 'invoices.ttyVoid', details: { invoice: `${inv.invoiceNumber} ${inv.invoiceDate} ${inv.buyerTin}`, numbers, note, before: { ttyStatus: inv.ttyStatus, ttyQty: num(inv.ttyQty), ttyNumbers: inv.ttyNumbers } } } })
    })
    res.json({ success: true, message: `${numbers.length} ta TTY bekor qilingan deb belgilandi — fakturaga qayta TTY yozish mumkin` })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
