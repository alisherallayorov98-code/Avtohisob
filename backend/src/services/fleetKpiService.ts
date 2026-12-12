// AutoHisob KPI — ma'lumot yig'ish (DB). Hisob qoidalari: lib/fleetKpi (pure, testlangan).
//
// Tenant izolatsiya: hamma so'rov tashkilot filiallari (aniq id ro'yxati) bilan chegaralangan,
// organizationId:null OR pattern YO'Q. Ko'rish doirasi (filial) controller'da qo'llanadi.
// Ochiq reyting yo'q: natijalar alifbo tartibida, xodim faqat o'zinikini ko'radi.

import { prisma } from '../lib/prisma'
import { computeConsumption } from '../lib/vehicleOverviewMath'
import { computeScore, DEFAULT_CAP_PERCENT, IndicatorScore } from '../lib/fleetKpi/score'
import {
  METRICS, KpiRole, getMetric, mechanicMetrics, driverMetrics, FuelInput,
} from '../lib/fleetKpi/metrics'
import { monthBounds, asOfFor } from '../lib/fleetKpi/period'

const db = prisma as any

export interface FleetKpiIndicatorDto {
  id: string; role: KpiRole; metric: string; label: string; unit: string; hint: string
  direction: 'higher' | 'lower'; target: number; weight: number; isActive: boolean; sortOrder: number
}

export interface FleetKpiRow {
  role: KpiRole
  /** mexanik — userId; haydovchi — Telegram chatId */
  subjectId: string
  name: string
  /** Ko'rish doirasi uchun: mexanik — xodim filiali, haydovchi — mashina(lar) filiali */
  branchIds: string[]
  vehicles: string[]
  score: number | null
  missingCount: number
  items: Array<IndicatorScore & { label: string; unit: string }>
}

export interface FleetKpiResults {
  month: string
  status: 'open' | 'closed'
  closedAt: string | null
  indicators: FleetKpiIndicatorDto[]
  rows: FleetKpiRow[]
}

/** Tashkilot filiallari (aniq id'lar). Org = Branch.organizationId yoki filialning o'zi. */
export async function getOrgBranchIds(orgId: string): Promise<string[]> {
  const rows = await db.branch.findMany({
    where: { OR: [{ organizationId: orgId }, { id: orgId }] },
    select: { id: true },
  })
  return rows.map((r: any) => r.id)
}

/** Standart ko'rsatkichlar (idempotent): katalogda bor, bazada yo'q metrikalar qo'shiladi. */
export async function ensureIndicators(orgId: string): Promise<void> {
  const existing = await db.fleetKpiIndicator.findMany({ where: { orgId }, select: { role: true, metric: true } })
  const have = new Set(existing.map((e: any) => `${e.role}:${e.metric}`))
  const missing = METRICS.filter(m => !have.has(`${m.role}:${m.key}`))
  if (missing.length === 0) return
  await db.fleetKpiIndicator.createMany({
    data: missing.map(m => ({
      orgId, role: m.role, metric: m.key, target: m.defaultTarget, weight: m.defaultWeight,
      sortOrder: METRICS.indexOf(m),
    })),
    skipDuplicates: true,
  })
}

export async function loadIndicators(orgId: string): Promise<FleetKpiIndicatorDto[]> {
  await ensureIndicators(orgId)
  const rows = await db.fleetKpiIndicator.findMany({ where: { orgId }, orderBy: [{ role: 'asc' }, { sortOrder: 'asc' }] })
  return rows
    .map((r: any) => {
      const def = getMetric(r.role, r.metric)
      if (!def) return null // katalogdan olib tashlangan eski metrika
      return {
        id: r.id, role: r.role, metric: r.metric, label: def.label, unit: def.unit, hint: def.hint,
        direction: def.direction, target: r.target, weight: r.weight, isActive: r.isActive, sortOrder: r.sortOrder,
      } as FleetKpiIndicatorDto
    })
    .filter(Boolean) as FleetKpiIndicatorDto[]
}

export async function loadExcluded(orgId: string): Promise<string[]> {
  const s = await db.fleetKpiSetting.findUnique({ where: { orgId } })
  return s?.excludedUserIds ?? []
}

function score(role: KpiRole, indicators: FleetKpiIndicatorDto[], values: Record<string, number | null>) {
  const active = indicators.filter(i => i.role === role && i.isActive)
  const r = computeScore(
    active.map(i => ({
      metric: i.metric, weight: i.weight, target: i.target, direction: i.direction,
      value: values[i.metric] ?? null,
    })),
    DEFAULT_CAP_PERCENT,
  )
  return {
    score: r.score,
    missingCount: r.missingCount,
    items: r.items.map((it, idx) => ({ ...it, label: active[idx].label, unit: active[idx].unit })),
  }
}

// ─── Mexaniklar ──────────────────────────────────────────────────────────────

/** Mexanik deb hisoblanadi: oxirgi 3 oyda tashkilot mashinasiga ta'mir kiritgan xodim. */
async function mechanicRows(
  orgId: string, month: string, branchIds: string[], indicators: FleetKpiIndicatorDto[],
  opts: { onlyUserId?: string },
): Promise<FleetKpiRow[]> {
  const { start, end } = monthBounds(month)
  const asOf = asOfFor(month)
  const lookback = new Date(start.getTime() - 62 * 86400000)
  const excluded = new Set(await loadExcluded(orgId))

  const recent = await db.maintenanceRecord.groupBy({
    by: ['performedById'],
    where: {
      vehicle: { branchId: { in: branchIds } },
      createdAt: { gte: lookback, lt: end },
      // Faqat qaytarib olingan yozuvi bor xodim mexanik hisoblanmaydi
      status: { not: 'withdrawn' },
      ...(opts.onlyUserId ? { performedById: opts.onlyUserId } : {}),
    },
  })
  const candidateIds = recent.map((r: any) => r.performedById).filter((id: string) => !excluded.has(id))
  if (candidateIds.length === 0) return []

  const users = await db.user.findMany({
    where: { id: { in: candidateIds }, role: { not: 'super_admin' } },
    select: { id: true, fullName: true, branchId: true, isActive: true },
  })

  const [records, oldParts] = await Promise.all([
    // all-statuses: rad etilgan ulushi uchun hamma status kerak; qaytarib olingani lib'da chiqariladi
    db.maintenanceRecord.findMany({
      where: {
        performedById: { in: users.map((u: any) => u.id) },
        vehicle: { branchId: { in: branchIds } },
        createdAt: { gte: start, lt: end },
      },
      select: {
        performedById: true, installationDate: true, createdAt: true, status: true,
        _count: { select: { evidence: true } },
      },
      take: 50000,
    }),
    db.oldPartDebt.findMany({
      where: { workerId: { in: users.map((u: any) => u.id) }, branchId: { in: branchIds }, createdAt: { lt: asOf } },
      select: { workerId: true, createdAt: true, status: true, submittedAt: true, approvedAt: true },
      take: 50000,
    }),
  ])

  const rows: FleetKpiRow[] = []
  for (const u of users) {
    const mine = records.filter((r: any) => r.performedById === u.id)
    // Ishdan ketgan va shu oyda hech narsa kiritmagan xodim ro'yxatga kirmaydi
    if (!u.isActive && mine.length === 0) continue
    const values = mechanicMetrics(
      mine.map((r: any) => ({
        installationDate: r.installationDate, createdAt: r.createdAt, status: r.status, evidenceCount: r._count.evidence,
      })),
      oldParts.filter((d: any) => d.workerId === u.id),
      asOf,
    )
    rows.push({
      role: 'mechanic', subjectId: u.id, name: u.fullName,
      branchIds: u.branchId ? [u.branchId] : [], vehicles: [],
      ...score('mechanic', indicators, values),
    })
  }
  return rows
}

// ─── Haydovchilar (Telegram parvarish boti) ──────────────────────────────────

async function driverRows(
  orgId: string, month: string, branchIds: string[], indicators: FleetKpiIndicatorDto[],
  opts: { onlyChatId?: string },
): Promise<FleetKpiRow[]> {
  const { start, end } = monthBounds(month)
  const asOf = asOfFor(month)
  // Topshiriq sanasi @db.Date (UTC yarim tun = kalendar kun)
  const dStart = new Date(`${month}-01T00:00:00.000Z`)
  const dEnd = new Date(dStart); dEnd.setUTCMonth(dEnd.getUTCMonth() + 1)

  const vehicles = await db.vehicle.findMany({
    where: { branchId: { in: branchIds } },
    select: { id: true, registrationNumber: true, branchId: true, fuelNormPer100km: true },
  })
  if (vehicles.length === 0) return []
  const vMap = new Map<string, any>(vehicles.map((v: any) => [v.id, v]))
  const vehicleIds = vehicles.map((v: any) => v.id)

  const [subs, links] = await Promise.all([
    db.vehicleCareSubmission.findMany({
      where: {
        organizationId: orgId, vehicleId: { in: vehicleIds }, dueDate: { gte: dStart, lt: dEnd },
        driverChatId: opts.onlyChatId ? opts.onlyChatId : { not: null },
      },
      select: { vehicleId: true, driverChatId: true, dueDate: true, status: true, submittedAt: true },
      take: 50000,
    }),
    db.vehicleCareDriver.findMany({
      where: { vehicleId: { in: vehicleIds }, ...(opts.onlyChatId ? { chatId: opts.onlyChatId } : {}) },
      select: { vehicleId: true, chatId: true, driverName: true, tgUsername: true },
    }),
  ])

  // Haydovchi → mashinalar (shu oydagi topshiriqlar + hozirgi bog'lanish)
  const byChat = new Map<string, { vehicles: Set<string>; name: string | null }>()
  const touch = (chatId: string) => {
    if (!byChat.has(chatId)) byChat.set(chatId, { vehicles: new Set(), name: null })
    return byChat.get(chatId)!
  }
  for (const l of links) {
    const d = touch(l.chatId)
    d.vehicles.add(l.vehicleId)
    d.name = d.name || l.driverName || (l.tgUsername ? `@${l.tgUsername}` : null)
  }
  for (const s of subs) touch(s.driverChatId).vehicles.add(s.vehicleId)
  if (byChat.size === 0) return []

  // Yoqilg'i: mashina bo'yicha oy ichidagi to'ldirishlar (fill-to-fill)
  const allVehicleIds = [...new Set([...byChat.values()].flatMap(d => [...d.vehicles]))]
  const fills = await db.fuelRecord.findMany({
    where: { vehicleId: { in: allVehicleIds }, refuelDate: { gte: start, lt: end } },
    select: { vehicleId: true, amountLiters: true, odometerReading: true, refuelDate: true },
    take: 50000,
  })
  const fuelByVehicle = new Map<string, FuelInput>()
  for (const vid of allVehicleIds) {
    const v = vMap.get(vid)
    const c = computeConsumption(
      fills.filter((f: any) => f.vehicleId === vid).map((f: any) => ({
        liters: Number(f.amountLiters), odometer: Number(f.odometerReading), date: f.refuelDate,
      })),
      v?.fuelNormPer100km != null ? Number(v.fuelNormPer100km) : null,
    )
    fuelByVehicle.set(vid, { overPct: c?.overPct ?? null, liters: c?.liters ?? 0 })
  }

  const rows: FleetKpiRow[] = []
  for (const [chatId, d] of byChat) {
    const vids = [...d.vehicles].filter(id => vMap.has(id))
    const values = driverMetrics(
      subs.filter((s: any) => s.driverChatId === chatId),
      vids.map(id => fuelByVehicle.get(id)!).filter(Boolean),
      asOf,
    )
    rows.push({
      role: 'driver', subjectId: chatId,
      name: d.name || 'Haydovchi (ismi kiritilmagan)',
      branchIds: [...new Set(vids.map(id => vMap.get(id).branchId as string))],
      vehicles: vids.map(id => vMap.get(id).registrationNumber as string).sort(),
      ...score('driver', indicators, values),
    })
  }
  return rows
}

// ─── Oy natijasi ─────────────────────────────────────────────────────────────

/**
 * Oy natijasi (butun tashkilot). Yopilgan oy — snapshot, aks holda jonli hisob.
 * `onlyUserId` / `onlyChatId` — bitta xodim/haydovchi uchun (o'z balli).
 */
export async function buildResults(
  orgId: string, month: string, opts: { onlyUserId?: string; onlyChatId?: string } = {},
): Promise<FleetKpiResults> {
  const period = await db.fleetKpiPeriod.findUnique({ where: { orgId_month: { orgId, month } } })
  if (period?.status === 'closed' && period.snapshot) {
    const snap = period.snapshot as FleetKpiResults
    const rows = snap.rows.filter(r =>
      (!opts.onlyUserId || (r.role === 'mechanic' && r.subjectId === opts.onlyUserId)) &&
      (!opts.onlyChatId || (r.role === 'driver' && r.subjectId === opts.onlyChatId)))
    return { ...snap, rows, status: 'closed', closedAt: period.closedAt ? new Date(period.closedAt).toISOString() : null }
  }

  const [indicators, branchIds] = await Promise.all([loadIndicators(orgId), getOrgBranchIds(orgId)])
  const wantMech = !opts.onlyChatId
  const wantDriver = !opts.onlyUserId
  const [mech, drv] = await Promise.all([
    wantMech ? mechanicRows(orgId, month, branchIds, indicators, { onlyUserId: opts.onlyUserId }) : Promise.resolve([]),
    wantDriver ? driverRows(orgId, month, branchIds, indicators, { onlyChatId: opts.onlyChatId }) : Promise.resolve([]),
  ])
  const rows = [...mech, ...drv].sort((a, b) => a.name.localeCompare(b.name))
  return { month, status: 'open', closedAt: null, indicators, rows }
}

export async function isPeriodClosed(orgId: string, month: string): Promise<boolean> {
  const p = await db.fleetKpiPeriod.findUnique({ where: { orgId_month: { orgId, month } } })
  return p?.status === 'closed'
}

/** Telegram chatId → shu haydovchi mashinalari bo'lgan tashkilotlar. */
export async function orgIdsForDriverChat(chatId: string): Promise<string[]> {
  const links = await db.vehicleCareDriver.findMany({ where: { chatId }, select: { vehicleId: true } })
  if (links.length === 0) return []
  const vehicles = await db.vehicle.findMany({
    where: { id: { in: links.map((l: any) => l.vehicleId) } },
    select: { branch: { select: { id: true, organizationId: true } } },
  })
  const ids = vehicles
    .map((v: any) => v.branch?.organizationId ?? v.branch?.id)
    .filter(Boolean) as string[]
  return [...new Set(ids)]
}
