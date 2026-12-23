// Buxgalteriya — korxonalar: bitta hisobda bir nechta korxona (har biri o'z STIR'i, Didox kabineti va hisobi bilan)
// hamda mashinani boshqa korxonadan qo'lda biriktirish. Ma'lumotlar qo'shilmaydi: har korxona o'z orgId'sida.

import crypto from 'crypto'
import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, digitsOnly, num } from '../lib/buxCommon'
import { attachedCarrier, MAX_COMPANIES } from '../lib/companies'
import { can } from '../lib/buxPermissions'

const db = prisma as any
const plateKey = (p: unknown) => String(p || '').replace(/\s+/g, '').toUpperCase()

/** Shu hisobdagi hamma korxona id'lari (birinchisi — asosiy) */
export async function groupIds(homeOrgId: string, tx: any = db): Promise<string[]> {
  const rows = await tx.buxCompany.findMany({ where: { ownerOrgId: homeOrgId }, orderBy: { createdAt: 'asc' }, select: { id: true } })
  return [homeOrgId, ...rows.map((r: any) => r.id)]
}

/** Shu STIR hisobdagi boshqa korxonada bormi — nomi qaytadi */
export async function tinOwner(homeOrgId: string, tin: string, exceptOrgId?: string, tx: any = db): Promise<string | null> {
  if (!tin) return null
  const ids = (await groupIds(homeOrgId, tx)).filter(id => id !== exceptOrgId)
  const s = await tx.buxSettings.findFirst({ where: { orgId: { in: ids }, companyTin: tin }, select: { companyName: true } })
  return s ? (s.companyName || tin) : null
}

/** Hisob o'zi qo'shimcha korxona doirasida ochilganmi (faqat shu korxona xodimi) — u yangi korxona ocha olmaydi */
const isSubCompany = async (homeOrgId: string) => Boolean(await db.buxCompany.findUnique({ where: { id: homeOrgId }, select: { id: true } }))

export async function listCompanies(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId, role } = req.buxUser!
    const ids = await groupIds(homeOrgId)
    const count = (model: any) => model.groupBy({ by: ['orgId'], where: { orgId: { in: ids } }, _count: { _all: true } })
    const [settings, inv, trips, vehicles, sub] = await Promise.all([
      db.buxSettings.findMany({ where: { orgId: { in: ids } }, select: { orgId: true, companyName: true, companyTin: true } }),
      count(db.buxInvoice), count(db.buxTrip), count(db.buxVehicle), isSubCompany(homeOrgId),
    ])
    const n = (rows: any[], id: string) => rows.find(r => r.orgId === id)?._count._all ?? 0
    res.json({
      success: true,
      data: {
        currentId: orgId,
        canManage: can(role, 'settings.manage') && !sub,
        companies: ids.map(id => {
          const s = settings.find((x: any) => x.orgId === id)
          return { id, isMain: id === homeOrgId, name: s?.companyName || null, tin: s?.companyTin || null, invoices: n(inv, id), trips: n(trips, id), vehicles: n(vehicles, id) }
        }),
      },
    })
  } catch (err) { next(err) }
}

export async function createCompany(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { homeOrgId, name: userName, id: userId } = req.buxUser!
    const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const tin = digitsOnly(req.body?.tin)
    if (!name) throw new BuxError('Korxona nomini kiriting')
    if (tin.length !== 9 && tin.length !== 14) throw new BuxError("Korxona STIR'i 9 raqam bo'lishi kerak")
    if (await isSubCompany(homeOrgId)) throw new BuxError("Yangi korxonani asosiy hisob administratori qo'shadi", 403)
    const id = `buxc-${crypto.randomUUID()}`
    await prisma.$transaction(async (tx: any) => {
      // Ikki marta bosilsa ham bitta korxona ikki marta ochilmasin
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bux-company:' + homeOrgId}))`
      const main = await tx.buxSettings.findUnique({ where: { orgId: homeOrgId } })
      if (!digitsOnly(main?.companyTin)) throw new BuxError("Avval asosiy korxonaning STIR'ini Sozlamalarda kiriting — hujjatlar aralashib ketmasligi uchun", 409)
      if ((await groupIds(homeOrgId, tx)).length >= MAX_COMPANIES) throw new BuxError(`Bitta hisobda ko'pi bilan ${MAX_COMPANIES} ta korxona bo'ladi`, 409)
      const dup = await tinOwner(homeOrgId, tin, undefined, tx)
      if (dup) throw new BuxError(`STIR ${tin} allaqachon qo'shilgan: ${dup}`, 409)
      await tx.buxCompany.create({ data: { id, ownerOrgId: homeOrgId, createdByName: userName } })
      // Umumiy ma'lumotnoma (o'lchov kodlari, Soliq ulanishi) ko'chiriladi; yuklash manzili va ELEX kodi — har korxonada o'ziniki
      await tx.buxSettings.create({
        data: { orgId: id, companyName: name, companyTin: tin, ttnBackdateDays: main.ttnBackdateDays, unitCodes: main.unitCodes ?? {}, soliqApiUrl: main.soliqApiUrl, soliqApiKey: main.soliqApiKey },
      })
      await tx.buxAuditLog.create({ data: { orgId: homeOrgId, userId, userName, action: 'company.create', details: { id, name, tin } } })
    })
    res.status(201).json({ success: true, data: { id }, message: `${name} qo'shildi` })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** O'chirish — faqat adashib qo'shilgan BO'SH korxona (faktura, TTY, fayl, mijoz, xodim yo'q) */
export async function deleteCompany(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { homeOrgId, name: userName, id: userId } = req.buxUser!
    await prisma.$transaction(async (tx: any) => {
      const c = await tx.buxCompany.findFirst({ where: { id: req.params.id, ownerOrgId: homeOrgId } })
      if (!c) throw new BuxError('Korxona topilmadi', 404)
      const where = { orgId: c.id }
      for (const [model, label] of [['buxInvoice', 'faktura'], ['buxTrip', 'TTY'], ['buxEttnBatch', 'yaratilgan fayl'], ['buxCustomer', 'mijoz'], ['buxUser', 'xodim']]) {
        if (await tx[model].count({ where })) throw new BuxError(`Bu korxonada ${label} bor — o'chirib bo'lmaydi`, 409)
      }
      const s = await tx.buxSettings.findUnique({ where, select: { companyName: true, companyTin: true } })
      await tx.buxVehicle.deleteMany({ where })
      await tx.buxSettings.deleteMany({ where })
      await tx.buxCompany.delete({ where: { id: c.id } })
      await tx.buxAuditLog.create({ data: { orgId: homeOrgId, userId, userName, action: 'company.delete', details: { id: c.id, name: s?.companyName, tin: s?.companyTin } } })
    })
    res.json({ success: true, message: "Korxona o'chirildi" })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

async function sourceCompany(homeOrgId: string, orgId: string, id: string) {
  if (!id || id === orgId || !(await groupIds(homeOrgId)).includes(id)) throw new BuxError('Korxona topilmadi', 404)
  return db.buxSettings.findUnique({ where: { orgId: id }, select: { companyName: true, companyTin: true } })
}

/** Boshqa korxona mashinalari — qo'lda tanlash oynasi uchun */
export async function listCompanyVehicles(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const from = String(req.query.from || '')
    await sourceCompany(homeOrgId, orgId, from)
    const [rows, mine] = await Promise.all([
      db.buxVehicle.findMany({ where: { orgId: from }, orderBy: { plateNumber: 'asc' } }),
      db.buxVehicle.findMany({ where: { orgId }, select: { plateNumber: true } }),
    ])
    const have = new Set(mine.map((v: any) => plateKey(v.plateNumber)))
    res.json({
      success: true,
      data: rows.map((v: any) => ({
        id: v.id, plateNumber: v.plateNumber, vehicleModel: v.vehicleModel, driverName: v.driverName, maxCapacity: num(v.maxCapacity),
        ownerType: v.ownerType, customerTin: v.customerTin, isActive: v.isActive, alreadyAdded: have.has(plateKey(v.plateNumber)),
      })),
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** POST /vehicles/attach { from, vehicleIds, carrier: 'owner' | 'self' } — tanlangan mashinalar joriy korxonaga ham biriktiriladi */
export async function attachVehicles(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const from = String(req.body?.from || '')
    const ids: string[] = Array.isArray(req.body?.vehicleIds) ? [...new Set<string>(req.body.vehicleIds.map(String))].slice(0, 500) : []
    if (!ids.length) throw new BuxError('Mashinalarni tanlang')
    if (!['owner', 'self'].includes(req.body?.carrier)) throw new BuxError('Tashuvchini tanlang')
    const source = await sourceCompany(homeOrgId, orgId, from)
    const target = await db.buxSettings.findUnique({ where: { orgId }, select: { companyTin: true } })
    let added = 0, skipped = 0
    await prisma.$transaction(async (tx: any) => {
      const rows = await tx.buxVehicle.findMany({ where: { orgId: from, id: { in: ids } } })
      const mine = await tx.buxVehicle.findMany({ where: { orgId }, select: { plateNumber: true } })
      const have = new Set(mine.map((v: any) => plateKey(v.plateNumber)))
      for (const v of rows) {
        if (have.has(plateKey(v.plateNumber))) { skipped++; continue }
        const carrier = attachedCarrier(v, { name: source?.companyName, tin: source?.companyTin }, target?.companyTin, req.body.carrier)
        if (typeof carrier === 'string') throw new BuxError(carrier, 422)
        const sharedId = v.sharedId || v.id
        if (!v.sharedId) await tx.buxVehicle.update({ where: { id: v.id }, data: { sharedId } })
        const { id: _id, orgId: _o, createdAt: _c, updatedAt: _u, ...rest } = v
        await tx.buxVehicle.create({ data: { ...rest, ...carrier, orgId, sharedId } })
        have.add(plateKey(v.plateNumber)); added++
      }
    })
    res.json({ success: true, data: { added, skipped }, message: `${added} ta mashina biriktirildi${skipped ? `, ${skipped} tasi avvaldan bor` : ''}` })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
