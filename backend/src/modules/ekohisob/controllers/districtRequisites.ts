// Tuman rekvizitlari (faqat admin — routes'da requireEkoAdmin).
import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { EkoRequest } from '../middleware/ekoAuth'
import { cleanRequisites, missingRequired } from '../lib/requisites'
import { logEkoAudit } from '../lib/ekoAudit'

async function findDistrict(req: EkoRequest) {
  return (prisma as any).ekoHisobDistrict.findFirst({
    where: { id: req.params.districtId, orgId: req.ekoUser!.orgId }, select: { id: true, name: true },
  })
}

export async function listDistrictRequisites(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.ekoUser!
    const [districts, rows] = await Promise.all([
      (prisma as any).ekoHisobDistrict.findMany({ where: { orgId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      (prisma as any).ekoHisobDistrictRequisites.findMany({ where: { orgId } }),
    ])
    const byId = new Map((rows as any[]).map(r => [r.districtId, r]))
    res.json({
      success: true,
      data: (districts as any[]).map(d => ({ ...d, requisites: byId.has(d.id) ? cleanRequisites(byId.get(d.id)) : null })),
    })
  } catch (err) { next(err) }
}

export async function saveDistrictRequisites(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.ekoUser!
    const district = await findDistrict(req)
    if (!district) { res.status(404).json({ success: false, error: 'Tuman topilmadi' }); return }
    const data = cleanRequisites(req.body)
    if (missingRequired(data).length) {
      res.status(400).json({ success: false, error: 'Rasmiy nomi, STIR va hisob raqami majburiy' })
      return
    }
    await (prisma as any).ekoHisobDistrictRequisites.upsert({
      where: { districtId: district.id },
      create: { districtId: district.id, orgId, ...data },
      update: data,
    })
    await logEkoAudit(req.ekoUser, {
      action: 'settings.update', targetType: 'settings', targetId: district.id, targetName: district.name,
      details: { districtRequisites: data },
    })
    res.json({ success: true, data })
  } catch (err) { next(err) }
}

/** O'chirilsa tuman yana umumiy rekvizitdan foydalanadi. */
export async function deleteDistrictRequisites(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const district = await findDistrict(req)
    if (!district) { res.status(404).json({ success: false, error: 'Tuman topilmadi' }); return }
    await (prisma as any).ekoHisobDistrictRequisites.deleteMany({ where: { districtId: district.id, orgId: req.ekoUser!.orgId } })
    await logEkoAudit(req.ekoUser, {
      action: 'settings.update', targetType: 'settings', targetId: district.id, targetName: district.name,
      details: { districtRequisites: null },
    })
    res.json({ success: true })
  } catch (err) { next(err) }
}
