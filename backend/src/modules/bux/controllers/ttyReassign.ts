// Buxgalteriya / ETTN — Didox rad etgan TTY'dagi mashinani boshqasiga almashtirish (TTY raqami/sanasi o'zgarmaydi;
// keyin "Qayta yuborish fayli" yangi mashina bilan quriladi). Eski mashina ixtiyoriy "Didox rad etgan" deb chetga olinadi —
// avtomatik taqsimotga kirmaydi, mashina tuzatilib saqlanganda belgi o'zi olinadi (controllers/vehicles.ts).

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num } from '../lib/buxCommon'
import { ttyState } from '../lib/ttyControl'
import { ttyBlockReason } from '../lib/invoiceStatus'
import { reassignCheck, RVehicle, RTrip } from '../lib/reassign'

const rv = (v: any): RVehicle => ({
  id: v.id, plateNumber: v.plateNumber, maxCapacity: num(v.maxCapacity), maxDailyTrips: v.maxDailyTrips, cargoType: v.cargoType,
  isActive: v.isActive, pausedUntil: v.pausedUntil, customerTin: v.customerTin, didoxBlocked: v.didoxBlocked,
})

/** Mashinaning shu kunlardagi reyslari soni (almashtirilayotgan reyslardan tashqari) */
async function tripsOnDays(orgId: string, vehicleIds: string[], days: string[], exceptIds: string[]) {
  const rows = await (prisma as any).buxTrip.groupBy({
    by: ['vehicleId', 'date'], where: { orgId, vehicleId: { in: vehicleIds }, date: { in: days }, id: { notIn: exceptIds } }, _count: { _all: true },
  })
  const out = new Map<string, Record<string, number>>()
  for (const r of rows) { const m = out.get(r.vehicleId) || {}; m[r.date] = r._count._all; out.set(r.vehicleId, m) }
  return out
}

/**
 * POST /tty/reassign { ids, vehicleId?, dryRun?, confirm?, blockOld?, blockReason? }
 * dryRun — har mashina uchun: mos keladimi (bloklovchi/ogohlantirish), Didox'dan o'tgan TTY'lari soni.
 */
export async function reassignTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, name: userName } = req.buxUser!
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, 500) as string[] : []
    if (!ids.length) throw new BuxError('TTY tanlanmagan')
    const tripRows = await (prisma as any).buxTrip.findMany({ where: { orgId, id: { in: ids } } })
    if (!tripRows.length) throw new BuxError('TTY topilmadi', 404)
    const trips: RTrip[] = tripRows.map((t: any) => ({ id: t.id, ttnNumber: t.ttnNumber, date: t.date, buyerTin: t.buyerTin, quantity: num(t.quantity), packaging: t.packaging, vehicleId: t.vehicleId, state: ttyState(t) }))
    const days = [...new Set(trips.map(t => t.date))]

    if (req.body?.dryRun) {
      const fleet = await (prisma as any).buxVehicle.findMany({ where: { orgId }, orderBy: { plateNumber: 'asc' } })
      const on = await tripsOnDays(orgId, fleet.map((v: any) => v.id), days, ids)
      const stats = await (prisma as any).buxTrip.groupBy({ by: ['vehicleId', 'didoxStatus'], where: { orgId, vehicleId: { in: fleet.map((v: any) => v.id) } }, _count: { _all: true } })
      const sent = new Map<string, number>()
      for (const s of stats) if (s.didoxStatus === 'sent') sent.set(s.vehicleId, s._count._all)
      const options = fleet.map((v: any) => {
        const c = reassignCheck(rv(v), trips, on.get(v.id) || {})
        return { id: v.id, plateNumber: v.plateNumber, vehicleModel: v.vehicleModel, driverName: v.driverName, maxCapacity: num(v.maxCapacity), ownerType: v.ownerType, didoxSent: sent.get(v.id) || 0, didoxBlocked: v.didoxBlocked, ...c }
      }).sort((a: any, b: any) => (a.blockers.length - b.blockers.length) || (a.warnings.length - b.warnings.length) || (b.didoxSent - a.didoxSent))
      const oldIds = [...new Set(trips.map(t => t.vehicleId).filter(Boolean))]
      const errs = await (prisma as any).buxTrip.findMany({ where: { orgId, id: { in: ids }, didoxError: { not: null } }, select: { didoxError: true }, take: 1 })
      res.json({ success: true, data: { options, current: fleet.filter((v: any) => oldIds.includes(v.id)).map((v: any) => ({ id: v.id, plateNumber: v.plateNumber, didoxBlocked: v.didoxBlocked })), suggestedReason: errs[0]?.didoxError || '' } })
      return
    }

    const v = await (prisma as any).buxVehicle.findFirst({ where: { orgId, id: String(req.body?.vehicleId || '') } })
    if (!v) throw new BuxError('Yangi mashina tanlanmagan', 404)
    const on = await tripsOnDays(orgId, [v.id], days, ids)
    const check = reassignCheck(rv(v), trips, on.get(v.id) || {})
    if (check.blockers.length) { res.status(422).json({ success: false, error: "Mashinani almashtirib bo'lmaydi", errors: check.blockers }); return }
    const invs = await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: [...new Set(tripRows.map((t: any) => t.invoiceId))] as string[] } }, select: { invoiceNumber: true, didoxDocStatus: true, didoxDocStatusText: true, didoxDocStatusAt: true, items: true } })
    const bad = invs.map((i: any) => [i, ttyBlockReason(i)]).filter((x: any) => x[1]).map(([i, why]: any) => `Faktura № ${i.invoiceNumber}: ${why}`)
    if (bad.length) { res.status(422).json({ success: false, error: bad.slice(0, 5).join('; '), errors: bad }); return }
    if (check.warnings.length && !req.body?.confirm) {
      res.status(409).json({ success: false, code: 'REASSIGN_WARN', error: 'Tekshiring — tasdiqlasangiz almashtiriladi', details: check.warnings }); return
    }
    const blockReason = String(req.body?.blockReason || '').replace(/\s+/g, ' ').trim().slice(0, 300)
    if (req.body?.blockOld && blockReason.length < 3) throw new BuxError("Eski mashinani chetga olish sababini yozing (masalan, Didox xatosi)")
    const oldPlates = new Map<string, string>(tripRows.map((t: any) => [t.id, t.plateNumber]))
    const oldVehicleIds = [...new Set(tripRows.map((t: any) => t.vehicleId).filter((x: any) => x && x !== v.id))] as string[]
    const now = new Date()
    await prisma.$transaction(async (tx: any) => {
      for (const t of trips) {
        await tx.buxTrip.updateMany({
          where: { orgId, id: t.id, OR: [{ didoxStatus: null }, { didoxStatus: { not: 'sent' } }] },
          data: { vehicleId: v.id, plateNumber: v.plateNumber, reassignedFrom: oldPlates.get(t.id) || null, reassignedAt: now, reassignedByName: userName },
        })
      }
      if (req.body?.blockOld && oldVehicleIds.length) {
        await tx.buxVehicle.updateMany({ where: { orgId, id: { in: oldVehicleIds } }, data: { didoxBlocked: blockReason, didoxBlockedAt: now } })
      }
    })
    res.json({ success: true, message: `${trips.length} ta TTY ${v.plateNumber} mashinasiga o'tkazildi${req.body?.blockOld && oldVehicleIds.length ? ` · ${oldVehicleIds.length} ta eski mashina taqsimotdan chetga olindi` : ''}. Endi "Qayta yuborish fayli"ni yarating.`, data: { ids: trips.map(t => t.id) } })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
