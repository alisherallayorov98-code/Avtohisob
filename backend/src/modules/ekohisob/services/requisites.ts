// Rekvizit yuklovchi — barcha chop etiladigan hujjatlar SHU yerdan oladi.
import { prisma } from '../../../lib/prisma'
import { getOrgSettings, EkoOrgSettings } from './orgSettings'
import { pickRequisites } from '../lib/requisites'

/** districtId → o'sha hujjat uchun amaldagi sozlama (rekvizit maydonlari almashtirilgan). */
export async function requisitesResolver(orgId: string): Promise<(districtId?: string | null) => EkoOrgSettings> {
  const general = await getOrgSettings(orgId)
  let rows: any[] = []
  try {
    rows = await (prisma as any).ekoHisobDistrictRequisites.findMany({ where: { orgId } })
  } catch { /* jadval yo'q yoki DB xatosi — umumiy rekvizit */ }
  const byDistrict = new Map(rows.map(r => [r.districtId, r]))
  return districtId => ({ ...general, ...pickRequisites(general, districtId ? byDistrict.get(districtId) : null) })
}

export async function getRequisites(orgId: string, districtId?: string | null): Promise<EkoOrgSettings> {
  return (await requisitesResolver(orgId))(districtId)
}
