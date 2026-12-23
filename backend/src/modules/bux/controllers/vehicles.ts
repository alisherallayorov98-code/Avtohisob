// Buxgalteriya / ETTN — tashuvchi mashinalar ro'yxati (alohida) + AutoHisob avtoparkidan import.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num, digitsOnly, DAY_RE } from '../lib/buxCommon'
import { sharedChanges } from '../lib/companies'
import { groupIds } from './companies'

const clip = (v: unknown, n = 150) => (v === undefined || v === null ? null : String(v).trim().slice(0, n) || null)
const plateKey = (p: unknown) => String(p || '').replace(/\s+/g, '').toUpperCase()

export const serializeVehicle = (v: any) => ({ ...v, maxCapacity: num(v.maxCapacity) })

function vehicleData(b: any) {
  const plateNumber = String(b.plateNumber || '').trim().toUpperCase().slice(0, 30)
  if (!plateNumber) throw new BuxError('Davlat raqami kiritilishi shart')
  const pinfl = digitsOnly(b.driverPinfl)
  if (pinfl && pinfl.length !== 14) throw new BuxError("Haydovchi JShShIR 14 xonali bo'lishi kerak")
  const capacity = num(b.maxCapacity)
  if (capacity <= 0) throw new BuxError("Yuk sig'imi (tonna) 0 dan katta bo'lishi kerak")
  return {
    plateNumber,
    vehicleModel: clip(b.vehicleModel, 100),
    trailerPlate: clip(b.trailerPlate, 30)?.toUpperCase() ?? null,
    trailerModel: clip(b.trailerModel, 100),
    driverName: clip(b.driverName),
    driverPinfl: pinfl || null,
    driverPhone: clip(b.driverPhone, 30),
    maxCapacity: capacity,
    maxDailyTrips: Math.min(20, Math.max(1, parseInt(b.maxDailyTrips) || 2)),
    cargoType: ['bag', 'bulk'].includes(b.cargoType) ? b.cargoType : 'any',
    ownerType: b.ownerType === 'third_party' ? 'third_party' : 'own',
    customerTin: digitsOnly(b.customerTin) || null,
    carrierName: clip(b.carrierName),
    carrierTin: digitsOnly(b.carrierTin) || null,
    isActive: b.isActive !== false,
    pausedUntil: DAY_RE.test(String(b.pausedUntil || '')) ? String(b.pausedUntil) : null,
  }
}

async function assertUniquePlate(orgId: string, plate: string, exceptId?: string) {
  const all = await (prisma as any).buxVehicle.findMany({ where: { orgId }, select: { id: true, plateNumber: true } })
  if (all.some((v: any) => v.id !== exceptId && plateKey(v.plateNumber) === plateKey(plate))) {
    throw new BuxError(`${plate} raqamli mashina ro'yxatda allaqachon bor`, 409)
  }
}

export async function listVehicles(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const rows = await (prisma as any).buxVehicle.findMany({ where: { orgId: req.buxUser!.orgId }, orderBy: [{ isActive: 'desc' }, { plateNumber: 'asc' }] })
    // Boshqa korxonalarga ham biriktirilgan mashinalar belgisi
    const keys = rows.map((v: any) => v.sharedId).filter(Boolean)
    const others = keys.length ? await (prisma as any).buxVehicle.findMany({ where: { sharedId: { in: keys }, orgId: { in: (await groupIds(req.buxUser!.homeOrgId)).filter(x => x !== req.buxUser!.orgId) } }, select: { sharedId: true, orgId: true } }) : []
    const names = new Map<string, string>(others.length ? (await (prisma as any).buxSettings.findMany({ where: { orgId: { in: others.map((o: any) => o.orgId) } }, select: { orgId: true, companyName: true } })).map((s: any) => [s.orgId, s.companyName]) : [])
    res.json({ success: true, data: rows.map((v: any) => ({ ...serializeVehicle(v), alsoIn: v.sharedId ? others.filter((o: any) => o.sharedId === v.sharedId).map((o: any) => names.get(o.orgId) || 'Asosiy korxona') : [] })) })
  } catch (err) { next(err) }
}

export async function createVehicle(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const data = vehicleData(req.body || {})
    await assertUniquePlate(orgId, data.plateNumber)
    const v = await (prisma as any).buxVehicle.create({ data: { orgId, ...data } })
    res.status(201).json({ success: true, data: serializeVehicle(v) })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

export async function updateVehicle(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const ex = await (prisma as any).buxVehicle.findFirst({ where: { id: req.params.id, orgId } })
    if (!ex) throw new BuxError('Mashina topilmadi', 404)
    const data: any = vehicleData({ ...ex, maxCapacity: num(ex.maxCapacity), ...(req.body || {}) })
    await assertUniquePlate(orgId, data.plateNumber, ex.id)
    // Didox rad etgan mashina: Didox tekshiradigan maydon tuzatilsa yoki qo'lda olinsa — belgi olinadi
    if (ex.didoxBlocked) {
      const keys = ['plateNumber', 'vehicleModel', 'trailerPlate', 'trailerModel', 'driverPinfl', 'carrierTin', 'ownerType', 'customerTin']
      const before: any = vehicleData({ ...ex, maxCapacity: num(ex.maxCapacity) || 1 })
      if (req.body?.clearDidoxBlock || keys.some(k => String(data[k] ?? '') !== String(before[k] ?? ''))) { data.didoxBlocked = null; data.didoxBlockedAt = null }
    }
    // Mashina va haydovchi ma'lumoti hamma korxonada bitta — o'zgargan maydonlar boshqa korxonadagi nusxaga ham yoziladi
    const shared = ex.sharedId ? sharedChanges({ ...ex, maxCapacity: num(ex.maxCapacity) }, data) : {}
    const siblings = Object.keys(shared).length
      ? await (prisma as any).buxVehicle.findMany({ where: { sharedId: ex.sharedId, id: { not: ex.id }, orgId: { in: await groupIds(homeOrgId) } }, select: { id: true, orgId: true } }) : []
    if (shared.plateNumber) for (const s of siblings) await assertUniquePlate(s.orgId, data.plateNumber, s.id)
    const [v] = await prisma.$transaction([
      (prisma as any).buxVehicle.update({ where: { id: ex.id }, data }),
      ...(siblings.length ? [(prisma as any).buxVehicle.updateMany({ where: { id: { in: siblings.map((s: any) => s.id) } }, data: shared })] : []),
    ])
    res.json({ success: true, data: serializeVehicle(v), syncedCompanies: siblings.length })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** O'chirish — reyslar jurnali raqam (plateNumber) nusxasini saqlaydi, hisobot buzilmaydi */
export async function deleteVehicle(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const ex = await (prisma as any).buxVehicle.findFirst({ where: { id: req.params.id, orgId } })
    if (!ex) throw new BuxError('Mashina topilmadi', 404)
    await (prisma as any).buxVehicle.delete({ where: { id: ex.id } })
    res.json({ success: true, message: "Mashina o'chirildi" })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** AutoHisob avtoparkidagi mashinalar — import oynasi uchun (allaqachon qo'shilganlari belgilanadi) */
export async function listFleetCandidates(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    if (homeOrgId.startsWith('bux-user-')) { res.json({ success: true, data: [] }); return }
    const [fleet, mine] = await Promise.all([
      (prisma as any).vehicle.findMany({
        where: { branch: { OR: [{ organizationId: homeOrgId }, { id: homeOrgId }] } },
        select: { id: true, registrationNumber: true, brand: true, model: true, status: true, branch: { select: { name: true } } },
        orderBy: { registrationNumber: 'asc' },
      }),
      (prisma as any).buxVehicle.findMany({ where: { orgId }, select: { plateNumber: true, sourceVehicleId: true } }),
    ])
    const plates = new Set(mine.map((v: any) => plateKey(v.plateNumber)))
    const sources = new Set(mine.map((v: any) => v.sourceVehicleId).filter(Boolean))
    res.json({
      success: true,
      data: fleet.map((v: any) => ({
        id: v.id, plateNumber: v.registrationNumber, model: [v.brand, v.model].filter(Boolean).join(' '),
        status: v.status, branchName: v.branch?.name ?? null,
        alreadyAdded: sources.has(v.id) || plates.has(plateKey(v.registrationNumber)),
      })),
    })
  } catch (err) { next(err) }
}

export async function importFromFleet(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const ids: string[] = Array.isArray(req.body?.vehicleIds) ? req.body.vehicleIds.map(String).slice(0, 500) : []
    if (!ids.length) throw new BuxError('Mashinalarni tanlang')
    if (homeOrgId.startsWith('bux-user-')) throw new BuxError('Avtopark topilmadi', 404)
    const capacity = num(req.body?.maxCapacity) || 30
    const cargoType = ['bag', 'bulk'].includes(req.body?.cargoType) ? req.body.cargoType : 'any'
    const fleet = await (prisma as any).vehicle.findMany({
      where: { id: { in: ids }, branch: { OR: [{ organizationId: homeOrgId }, { id: homeOrgId }] } },
      select: { id: true, registrationNumber: true, brand: true, model: true, status: true },
    })
    const mine = await (prisma as any).buxVehicle.findMany({ where: { orgId }, select: { plateNumber: true, sourceVehicleId: true } })
    const plates = new Set(mine.map((v: any) => plateKey(v.plateNumber)))
    const sources = new Set(mine.map((v: any) => v.sourceVehicleId).filter(Boolean))
    let added = 0
    for (const v of fleet) {
      if (sources.has(v.id) || plates.has(plateKey(v.registrationNumber))) continue
      await (prisma as any).buxVehicle.create({
        data: {
          orgId, plateNumber: String(v.registrationNumber).toUpperCase(), vehicleModel: [v.brand, v.model].filter(Boolean).join(' ').slice(0, 100) || null,
          maxCapacity: capacity, cargoType, ownerType: 'own', isActive: v.status === 'active', sourceVehicleId: v.id,
        },
      })
      plates.add(plateKey(v.registrationNumber)); added++
    }
    res.json({ success: true, data: { added, skipped: fleet.length - added }, message: `${added} ta mashina qo'shildi` })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
