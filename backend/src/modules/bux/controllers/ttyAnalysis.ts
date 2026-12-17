// Buxgalteriya / ETTN — "Farq tahlili" (TTY nazorati): o'tmagan TTY'lar o'tganlardan nimasi bilan farq qiladi,
// Didox xato matnini kiritish (tizim shundan o'rganadi), fayl yaratishdan oldingi xavf ogohlantirishi.
// Hisob — lib/ttyAnomaly.ts (pure); bu yerda faqat ma'lumot yig'ish.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num } from '../lib/buxCommon'
import { EttnAllocation } from '../lib/ettnRows'
import { itemsOf, unitCodeFor, carrierTinFor, DidoxSettings } from '../lib/didoxRows'
import { ttyState, ttyGroup } from '../lib/ttyControl'
import { analyzeTrips, preflightRisks, TripFeat, FeatState } from '../lib/ttyAnomaly'
import { loadSettings } from './settings'

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

/** Bitta reys (allocation) → tahlil belgilari */
export function allocFeat(a: EttnAllocation, ds: DidoxSettings, extra: { id: string; vehicleId: string | null; state: FeatState; district?: string }): TripFeat {
  const v = a.vehicle
  const items = itemsOf(a)
  return {
    id: extra.id, date: String(a.ttnDate || ''), state: extra.state, invoiceNumber: a.invoice.invoiceNumber,
    vehicleId: extra.vehicleId, plate: String(v.plateNumber || ''),
    carrierTin: carrierTinFor(a, ds), driverPinfl: digits(v.driverPinfl), buyerTin: digits(a.invoice.buyerTin),
    district: extra.district ?? (a.address?.oblastCode && a.address?.rayonCode ? `${a.address.oblastCode}:${a.address.rayonCode}` : ''),
    products: items.map(it => ({ mxik: digits(it.productMxik), name: String(it.productName || ''), unitCode: unitCodeFor(it, ds) })),
    texts: [
      { label: 'Davlat raqami', value: v.plateNumber, plate: true },
      { label: 'Mashina modeli', value: v.vehicleModel },
      { label: 'Tirkama raqami', value: v.trailerPlate, plate: true },
      { label: 'Tirkama modeli', value: v.trailerModel },
      ...items.map(it => ({ label: 'Mahsulot nomi', value: it.productName })),
    ],
  }
}

async function settingsOf(orgId: string): Promise<DidoxSettings> {
  const s = await loadSettings(orgId)
  return { companyTin: s.companyTin, unitCodes: (s.unitCodes as Record<string, string>) || {} }
}

/** Tashkilotning barcha TTY'lari — hozirgi mashina/faktura ma'lumoti bilan */
export async function loadTripFeatures(orgId: string, ds?: DidoxSettings): Promise<TripFeat[]> {
  const settings = ds || await settingsOf(orgId)
  const trips = await (prisma as any).buxTrip.findMany({ where: { orgId }, orderBy: { date: 'desc' }, take: 20000 })
  if (!trips.length) return []
  const invIds = [...new Set(trips.map((t: any) => t.invoiceId))] as string[]
  const invoices = await (prisma as any).buxInvoice.findMany({
    where: { orgId, id: { in: invIds } },
    select: { id: true, invoiceNumber: true, buyerTin: true, quantity: true, packaging: true, items: true },
  })
  const invMap = new Map<string, any>(invoices.map((i: any) => [i.id, i]))
  const vehicles = await (prisma as any).buxVehicle.findMany({ where: { orgId } })
  const vMap = new Map<string, any>(vehicles.map((v: any) => [v.id, v]))
  const out: TripFeat[] = []
  for (const t of trips) {
    const inv = invMap.get(t.invoiceId), v = t.vehicleId ? vMap.get(t.vehicleId) : null
    const grp = ttyGroup(ttyState(t))
    const state: FeatState = grp === 'sent' ? 'sent' : grp === 'problem' ? 'problem' : 'other'
    const a: EttnAllocation = {
      invoice: { id: t.invoiceId, invoiceNumber: t.invoiceNumber, buyerTin: t.buyerTin, quantity: num(inv?.quantity ?? t.quantity), packaging: inv?.packaging, items: inv?.items || [] } as any,
      vehicle: v ? {
        plateNumber: v.plateNumber, trailerPlate: v.trailerPlate, driverPinfl: v.driverPinfl, ownerType: v.ownerType,
        vehicleModel: v.vehicleModel, trailerModel: v.trailerModel, carrierTin: v.carrierTin, customerTin: v.customerTin,
      } : { plateNumber: t.plateNumber } as any,
      quantity: num(t.quantity), packaging: (t.packaging === 'bag' || t.packaging === 'bulk') ? t.packaging : 'any',
      address: { oblastCode: t.addrOblast || '', rayonCode: t.addrRayon || '' } as any,
      ttnDate: t.date,
    }
    const f = allocFeat(a, settings, { id: t.id, vehicleId: v ? t.vehicleId : null, state, district: t.addrOblast && t.addrRayon ? `${t.addrOblast}:${t.addrRayon}` : '' })
    f.didoxError = t.didoxError
    f.didoxErrorAt = t.didoxErrorAt
    f.checkedAt = t.didoxCheckedAt || t.didoxMarkedAt
    out.push(f)
  }
  return out
}

/** Yangi fayl reyslari uchun xavf ogohlantirishlari (generate'dan chaqiriladi) */
export async function preflightFor(orgId: string, list: { a: EttnAllocation; vehicleId: string }[], ds: DidoxSettings): Promise<string[]> {
  const history = await loadTripFeatures(orgId, ds)
  if (!history.length) return []
  const next = list.map((x, i) => allocFeat(x.a, ds, { id: `new${i}`, vehicleId: x.vehicleId, state: 'other' }))
  return preflightRisks(history, next)
}

/** GET /tty/analysis — muammoli TTY'lar farq belgilari + umumiy xulosa */
export async function analyzeTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const feats = await loadTripFeatures(orgId)
    const r = analyzeTrips(feats)
    res.json({ success: true, data: r })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** POST /tty/error — Didox bergan xato matnini yozish (bo'sh matn — o'chirish). Yuborilgan TTY'ga yozilmaydi. */
export async function setTtyError(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, name: userName } = req.buxUser!
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, 2000) as string[] : []
    if (!ids.length) throw new BuxError('TTY tanlanmagan')
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 500)
    if (text && text.length < 3) throw new BuxError("Didox xato matnini to'liqroq yozing")
    const r = await (prisma as any).buxTrip.updateMany({
      where: { orgId, id: { in: ids }, OR: [{ didoxStatus: null }, { didoxStatus: { not: 'sent' } }] },
      data: text ? { didoxError: text, didoxErrorAt: new Date(), didoxErrorByName: userName } : { didoxError: null, didoxErrorAt: null, didoxErrorByName: null },
    })
    res.json({ success: true, message: text ? `${r.count} ta TTY'ga Didox xatosi yozildi — tizim endi shu holatni oldindan ogohlantiradi` : `${r.count} ta TTY'dan xato matni olib tashlandi` })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
