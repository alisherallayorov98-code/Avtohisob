// AutoHisob KPI (mexanik + haydovchi) — API. 1-bosqich: faqat ball.
import { prisma } from '../lib/prisma'
import { AppError } from '../middleware/errorHandler'
import { resolveOrgId, getOrgFilter } from '../lib/orgFilter'
import { METRICS } from '../lib/fleetKpi/metrics'
import { validateIndicatorSettings } from '../lib/fleetKpi/score'
import { isValidMonth, currentMonth, decideClose } from '../lib/fleetKpi/period'
import {
  buildResults, loadIndicators, loadExcluded, isPeriodClosed, getOrgBranchIds, FleetKpiResults,
} from '../services/fleetKpiService'

interface AuthUser { id: string; role: string; branchId?: string | null }

const db = prisma as any

async function orgOf(user: AuthUser): Promise<string> {
  const orgId = await resolveOrgId(user)
  if (!orgId) throw new AppError('Tashkilot aniqlanmadi', 400)
  return orgId
}

function monthOf(q: unknown): string {
  const m = q === undefined || q === '' ? currentMonth() : String(q)
  if (!isValidMonth(m)) throw new AppError("Oy formati noto'g'ri (YYYY-MM)", 400)
  return m
}

async function audit(user: AuthUser, action: string, entityId: string, newData: unknown) {
  await db.auditLog.create({
    data: { userId: user.id, action, entityType: 'FleetKpi', entityId, newData: JSON.parse(JSON.stringify(newData)) },
  }).catch(() => {})
}

// ─── Sozlama (admin) ─────────────────────────────────────────────────────────

/** GET /scheme — ko'rsatkichlar, chiqarilgan xodimlar va tanlash uchun xodimlar ro'yxati. */
export async function getScheme(user: AuthUser) {
  const orgId = await orgOf(user)
  const [indicators, excludedUserIds, branchIds] = await Promise.all([
    loadIndicators(orgId), loadExcluded(orgId), getOrgBranchIds(orgId),
  ])
  const users = await db.user.findMany({
    where: { branchId: { in: branchIds }, isActive: true, role: { notIn: ['super_admin', 'ekohisob_user'] } },
    select: { id: true, fullName: true, role: true },
    orderBy: { fullName: 'asc' },
  })
  return { indicators, excludedUserIds, users, metrics: METRICS }
}

/** PUT /indicators/:id — maqsad, vazn, faollik. Yo'nalish katalogda qat'iy. */
export async function updateIndicator(user: AuthUser, id: string, body: any) {
  const orgId = await orgOf(user)
  const all = await loadIndicators(orgId)
  const existing = all.find(i => i.id === id)
  if (!existing) throw new AppError("Ko'rsatkich topilmadi", 404)

  const weight = body.weight ?? existing.weight
  const target = body.target ?? existing.target
  const err = validateIndicatorSettings({ weight, target }, existing.direction)
  if (err) throw new AppError(err, 400)

  const data: any = { weight: Math.round(Number(weight)), target: Number(target) }
  if (body.isActive !== undefined) data.isActive = Boolean(body.isActive)
  await db.fleetKpiIndicator.update({ where: { id: existing.id }, data })
  await audit(user, 'fleet_kpi_indicator_update', existing.id, {
    metric: `${existing.role}:${existing.metric}`,
    before: { weight: existing.weight, target: existing.target, isActive: existing.isActive },
    after: data,
  })
  return (await loadIndicators(orgId)).find(i => i.id === id)
}

/** PUT /settings — KPI'dan chiqarilgan xodimlar (faqat shu tashkilot xodimlari qabul qilinadi). */
export async function updateSettings(user: AuthUser, body: any) {
  const orgId = await orgOf(user)
  const raw: unknown[] = Array.isArray(body.excludedUserIds) ? body.excludedUserIds : []
  const ids = [...new Set(raw.map(String))].slice(0, 500)
  const branchIds = await getOrgBranchIds(orgId)
  const valid = ids.length
    ? await db.user.findMany({ where: { id: { in: ids }, branchId: { in: branchIds } }, select: { id: true } })
    : []
  const excludedUserIds = valid.map((u: any) => u.id)
  await db.fleetKpiSetting.upsert({
    where: { orgId },
    create: { orgId, excludedUserIds },
    update: { excludedUserIds },
  })
  await audit(user, 'fleet_kpi_settings_update', orgId, { excludedUserIds })
  return { excludedUserIds }
}

// ─── Natijalar ───────────────────────────────────────────────────────────────

/** Ko'rish doirasi: filial rahbari faqat o'z filiali xodim/haydovchilarini ko'radi. */
async function scopeRows(user: AuthUser, data: FleetKpiResults): Promise<FleetKpiResults> {
  const filter = await getOrgFilter(user)
  if (filter.type !== 'single') return data
  return { ...data, rows: data.rows.filter(r => r.branchIds.includes(filter.branchId)) }
}

/** GET /results?month= — rahbariyat uchun (admin, manager, branch_manager). */
export async function getResults(user: AuthUser, month: unknown) {
  const orgId = await orgOf(user)
  return scopeRows(user, await buildResults(orgId, monthOf(month)))
}

/** GET /my?month= — xodim FAQAT o'z balli (boshqalar ko'rinmaydi). */
export async function getMy(user: AuthUser, month: unknown) {
  const orgId = await orgOf(user)
  const m = monthOf(month)
  const data = await buildResults(orgId, m, { onlyUserId: user.id })
  const mine = data.rows.find(r => r.role === 'mechanic' && r.subjectId === user.id) ?? null
  return { month: m, status: data.status, result: mine }
}

// ─── Oy davri (admin) ────────────────────────────────────────────────────────

export async function closePeriod(user: AuthUser, month: string) {
  const orgId = await orgOf(user)
  const decision = decideClose({ month, currentMonth: currentMonth(), alreadyClosed: await isPeriodClosed(orgId, month) })
  if (!decision.ok) throw new AppError(decision.error, decision.status)

  const results = await buildResults(orgId, month)
  const snapshot = JSON.parse(JSON.stringify(results))
  await db.fleetKpiPeriod.upsert({
    where: { orgId_month: { orgId, month } },
    create: { orgId, month, status: 'closed', snapshot, closedAt: new Date(), closedBy: user.id },
    update: { status: 'closed', snapshot, closedAt: new Date(), closedBy: user.id },
  })
  await audit(user, 'fleet_kpi_close', month, {
    month, rows: results.rows.map(r => ({ role: r.role, id: r.subjectId, name: r.name, score: r.score })),
  })
  return { month, count: results.rows.length }
}

export async function reopenPeriod(user: AuthUser, month: string, body: any) {
  const orgId = await orgOf(user)
  if (!isValidMonth(month)) throw new AppError("Oy formati noto'g'ri", 400)
  const reason = String(body?.reason ?? '').trim()
  if (reason.length < 10) throw new AppError("Qayta ochish sababi kamida 10 belgi bo'lishi shart", 400)
  const period = await db.fleetKpiPeriod.findUnique({ where: { orgId_month: { orgId, month } } })
  if (!period || period.status !== 'closed') throw new AppError('Bu oy yopilmagan', 409)
  // Eski snapshot o'chirilmaydi — qayta yopilganda almashadi; avvalgi ballar jurnalga yoziladi
  await db.fleetKpiPeriod.update({
    where: { id: period.id },
    data: { status: 'open', closedAt: null, closedBy: null, reopenedCount: { increment: 1 } },
  })
  const snap = period.snapshot as FleetKpiResults | null
  await audit(user, 'fleet_kpi_reopen', month, {
    month, reason,
    previousRows: snap?.rows?.map(r => ({ role: r.role, id: r.subjectId, name: r.name, score: r.score })) ?? null,
  })
  return { month }
}
