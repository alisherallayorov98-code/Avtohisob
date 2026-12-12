// Filial nazorati (rahbar kabineti) — ma'lumot yig'ish. Hisob qoidalari: lib/branchControl (pure, testlangan).
//
// Har bir "fakt" (masala, xarajat, KPI qatori) filial bilan belgilanadi — shu sababli bitta yig'ishdan
// ham umumiy ko'rinish, ham filiallar jadvali chiqadi (admin uchun qo'shimcha so'rov yo'q).
// Tenant izolatsiya: barcha so'rovlar aniq filial id ro'yxati bilan (OR-null pattern YO'Q).

import { prisma } from '../lib/prisma'
import { effectiveServiceCurrentKm, computeServiceStatus } from '../lib/serviceStatus'
import { formatUzDate } from '../lib/dateFormat'
import {
  AttentionKind, AttentionDetail, AttentionItem, buildAttention, overallVerdict, Verdict, docState,
  costSummary, CostSummary, CostParts, reportPeriods, kpiTeam, KpiTeam, KPI_LOW_SCORE,
} from '../lib/branchControl'
import { isOldPartOverdue } from '../lib/fleetKpi/metrics'
import { dayKey, calendarKey, isValidMonth, currentMonth } from '../lib/fleetKpi/period'
import { buildResults, FleetKpiRow } from './fleetKpiService'

const db = prisma as any

const SERVICE_LABELS: Record<string, string> = {
  oil_change: 'Moy', air_filter: 'Havo filtri', fuel_filter: "Yoqilg'i filtri", gearbox_oil: 'Karobka moyi',
  coolant: 'Antifriz', brake_fluid: 'Tormoz suyuqligi', timing_belt: 'GRM tasmasi', spark_plug: 'Svecha',
  brake_pads: 'Tormoz kolodkasi',
}

/** Bitta masala yozuvi (filial bilan) */
interface Fact extends AttentionDetail { kind: AttentionKind; branchId: string }

export interface BranchRow {
  branchId: string
  name: string
  vehicles: number
  critical: number
  warning: number
  cost: number
  mechanicAvg: number | null
  driverAvg: number | null
}

export interface ControlData {
  generatedAt: string
  month: string
  partial: boolean
  branches: Array<{ id: string; name: string }>
  vehicleCount: number
  verdict: Verdict
  attention: AttentionItem[]
  costs: CostSummary
  kpi: { mechanic: KpiTeam; driver: KpiTeam; status: 'open' | 'closed' }
  /** Bir nechta filial bo'lsa — taqqoslash jadvali (jamoaviy, shaxsiy reyting emas) */
  byBranch: BranchRow[]
  /** Excel uchun: to'liq ro'yxatlar (ekranda cheklangan) */
  facts: Array<Fact & { branchName: string; kindLabel: string }>
  kpiRows: FleetKpiRow[]
}

const KIND_SHORT: Record<AttentionKind, string> = {
  docs_expired: "Hujjat muddati o'tgan", service_overdue: "Xizmat muddati o'tgan", center_requests: 'Markaz savoli',
  pending_approval: 'Tasdiq kutmoqda', old_parts: 'Eski qism topshirilmagan', care_overdue: 'Parvarish bajarilmagan',
  docs_expiring: 'Hujjat tugayapti', kpi_low: 'KPI past',
}

const SEVERITY_OF: Record<AttentionKind, 'critical' | 'warning' | 'info'> = {
  docs_expired: 'critical', service_overdue: 'critical', center_requests: 'warning', pending_approval: 'warning',
  old_parts: 'warning', care_overdue: 'warning', docs_expiring: 'info', kpi_low: 'info',
}

async function sumByVehicle(
  model: 'maintenanceRecord' | 'fuelRecord' | 'expense', vehicleIds: string[], start: Date, end: Date,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (vehicleIds.length === 0) return out
  let rows: any[] = []
  if (model === 'maintenanceRecord') {
    rows = await db.maintenanceRecord.groupBy({
      by: ['vehicleId'],
      where: { status: 'approved', vehicleId: { in: vehicleIds }, installationDate: { gte: start, lt: end } },
      _sum: { cost: true, laborCost: true },
    })
    for (const r of rows) out.set(r.vehicleId, Number(r._sum.cost || 0) + Number(r._sum.laborCost || 0))
  } else if (model === 'fuelRecord') {
    rows = await db.fuelRecord.groupBy({
      by: ['vehicleId'],
      where: { vehicleId: { in: vehicleIds }, refuelDate: { gte: start, lt: end } },
      _sum: { cost: true },
    })
    for (const r of rows) out.set(r.vehicleId, Number(r._sum.cost || 0))
  } else {
    rows = await db.expense.groupBy({
      by: ['vehicleId'],
      where: { vehicleId: { in: vehicleIds }, expenseDate: { gte: start, lt: end } },
      _sum: { amount: true },
    })
    for (const r of rows) out.set(r.vehicleId, Number(r._sum.amount || 0))
  }
  return out
}

/**
 * Filial(lar) nazorat ma'lumoti.
 * @param branchIds ko'rish doirasidagi filiallar (controller tenant/rol bo'yicha aniqlaydi)
 * @param isAdmin admin — tasdiq kutayotgan ta'mirlarni ko'radi (u tasdiqlaydi); filial — markaz savollarini
 */
export async function buildControl(params: {
  orgId: string; branchIds: string[]; isAdmin: boolean; month?: string; now?: Date
}): Promise<ControlData> {
  const { orgId, branchIds, isAdmin } = params
  const now = params.now ?? new Date()
  const month = params.month && isValidMonth(params.month) ? params.month : currentMonth(now)
  const periods = reportPeriods(month, now)
  const today = dayKey(now)

  const [branches, vehicles] = await Promise.all([
    db.branch.findMany({ where: { id: { in: branchIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.vehicle.findMany({
      where: { branchId: { in: branchIds } },
      select: {
        id: true, registrationNumber: true, branchId: true, mileage: true, status: true,
        insuranceExpiry: true, techInspectionExpiry: true,
      },
    }),
  ])
  const branchName = new Map<string, string>(branches.map((b: any) => [b.id, b.name]))
  const vMap = new Map<string, any>(vehicles.map((v: any) => [v.id, v]))
  const vehicleIds = vehicles.map((v: any) => v.id)
  const working = vehicles.filter((v: any) => v.status !== 'inactive')
  const workingIds = working.map((v: any) => v.id)

  const facts: Fact[] = []
  const vehicleFact = (kind: AttentionKind, vehicleId: string, note: string, path?: string) => {
    const v = vMap.get(vehicleId)
    if (v) facts.push({ kind, branchId: v.branchId, title: v.registrationNumber, note, path })
  }

  // 1) Hujjatlar (faol mashinalar): har mashina bir marta, eng jiddiy holat bilan
  for (const v of working) {
    const ins = docState(v.insuranceExpiry, now)
    const tech = docState(v.techInspectionExpiry, now)
    const parts: string[] = []
    if (ins !== 'ok') parts.push(`Sug'urta ${ins === 'expired' ? 'tugagan' : 'tugaydi'}: ${formatUzDate(v.insuranceExpiry)}`)
    if (tech !== 'ok') parts.push(`Texosmotr ${tech === 'expired' ? 'tugagan' : 'tugaydi'}: ${formatUzDate(v.techInspectionExpiry)}`)
    if (parts.length === 0) continue
    const kind: AttentionKind = ins === 'expired' || tech === 'expired' ? 'docs_expired' : 'docs_expiring'
    vehicleFact(kind, v.id, parts.join(' · '), `/vehicles/${v.id}`)
  }

  const [intervals, pending, oldParts, careSubs, requests, kpi] = await Promise.all([
    // 2) Xizmat (moy/filtr) — saqlangan statusga emas, JONLI hisobga tayanadi (Wialon shkala langari)
    workingIds.length
      ? db.serviceInterval.findMany({
          where: { vehicleId: { in: workingIds }, nextDueKm: { not: null } },
          select: { vehicleId: true, serviceType: true, nextDueKm: true, warningKm: true, lastServiceKm: true, serviceOdometerKm: true },
        })
      : [],
    // 3) Tasdiq kutayotgan ta'mirlar — faqat admin (u tasdiqlaydi)
    isAdmin && vehicleIds.length
      ? db.maintenanceRecord.findMany({
          where: { status: 'pending_approval', vehicleId: { in: vehicleIds } },
          select: { vehicleId: true, installationDate: true, performedBy: { select: { fullName: true } } },
          orderBy: { createdAt: 'asc' },
          take: 500,
        })
      : [],
    // 4) Eski qismlar
    db.oldPartDebt.findMany({
      where: { branchId: { in: branchIds }, status: { in: ['open', 'rejected'] } },
      select: { branchId: true, createdAt: true, status: true, workerName: true, sparePartName: true, vehicleLabel: true },
      take: 2000,
    }),
    // 5) Parvarish: belgilangan kuni o'tib ketgan, bajarilmagan
    workingIds.length
      ? db.vehicleCareSubmission.findMany({
          where: {
            organizationId: orgId, vehicleId: { in: workingIds }, status: 'pending',
            dueDate: { lt: new Date(`${today}T00:00:00.000Z`) },
          },
          select: { vehicleId: true, taskId: true, dueDate: true },
          orderBy: { dueDate: 'asc' },
          take: 2000,
        })
      : [],
    // 6) Markaz savollari — filial javob berishi kerak bo'lganlari
    !isAdmin
      ? db.insightRequest.findMany({
          where: { orgId, branchId: { in: branchIds }, status: 'open' },
          select: { branchId: true, title: true, plate: true, dueDate: true },
          orderBy: { createdAt: 'asc' },
          take: 500,
        })
      : [],
    buildResults(orgId, month),
  ])

  for (const iv of intervals) {
    const v = vMap.get(iv.vehicleId)
    const eff = effectiveServiceCurrentKm(Number(v.mileage || 0), iv.lastServiceKm, iv.serviceOdometerKm)
    if (computeServiceStatus(iv.nextDueKm, iv.warningKm, eff) !== 'overdue') continue
    const over = Math.round(eff - iv.nextDueKm)
    vehicleFact('service_overdue', iv.vehicleId,
      `${SERVICE_LABELS[iv.serviceType] ?? iv.serviceType}: ${over.toLocaleString('ru-RU')} km o'tib ketgan`, '/oil-change')
  }

  for (const p of pending) {
    vehicleFact('pending_approval', p.vehicleId,
      `${formatUzDate(p.installationDate)} · ${p.performedBy?.fullName ?? ''}`.trim(), '/maintenance?tab=pending')
  }

  for (const d of oldParts) {
    if (!isOldPartOverdue(d, now)) continue
    facts.push({
      kind: 'old_parts', branchId: d.branchId, title: d.workerName,
      note: `${d.sparePartName} · ${d.vehicleLabel}`, path: '/maintenance?tab=old-parts',
    })
  }

  if (careSubs.length) {
    const tasks = await db.vehicleCareTask.findMany({
      where: { organizationId: orgId, id: { in: [...new Set(careSubs.map((s: any) => s.taskId))] } },
      select: { id: true, name: true },
    })
    const taskName = new Map<string, string>(tasks.map((t: any) => [t.id, t.name]))
    for (const s of careSubs) {
      vehicleFact('care_overdue', s.vehicleId,
        `${taskName.get(s.taskId) ?? 'Topshiriq'} · ${formatUzDate(calendarKey(s.dueDate))}`, '/vehicle-care')
    }
  }

  for (const r of requests) {
    facts.push({
      kind: 'center_requests', branchId: r.branchId, title: r.plate || r.title,
      note: r.plate ? r.title : (r.dueDate ? `Muddat: ${formatUzDate(r.dueDate)}` : undefined), path: '/insight-requests',
    })
  }

  // KPI — ko'rish doirasidagi filial xodim/haydovchilari
  const inScope = new Set(branchIds)
  const kpiRows = kpi.rows.filter(r => r.branchIds.some(b => inScope.has(b)))
  for (const r of kpiRows) {
    if (r.score === null || r.score >= KPI_LOW_SCORE) continue
    const bId = r.branchIds.find(b => inScope.has(b))!
    facts.push({
      kind: 'kpi_low', branchId: bId, title: r.name,
      note: `${r.role === 'mechanic' ? 'Mexanik' : 'Haydovchi'} · ball ${r.score}`, path: '/kpi',
    })
  }

  // Xarajat (joriy davr va taqqoslash davri) — mashina bo'yicha, keyin filialga
  const [cRep, cFuel, cOther, pRep, pFuel, pOther] = await Promise.all([
    sumByVehicle('maintenanceRecord', vehicleIds, periods.cur.start, periods.cur.end),
    sumByVehicle('fuelRecord', vehicleIds, periods.cur.start, periods.cur.end),
    sumByVehicle('expense', vehicleIds, periods.cur.start, periods.cur.end),
    sumByVehicle('maintenanceRecord', vehicleIds, periods.prev.start, periods.prev.end),
    sumByVehicle('fuelRecord', vehicleIds, periods.prev.start, periods.prev.end),
    sumByVehicle('expense', vehicleIds, periods.prev.start, periods.prev.end),
  ])
  const sumWhere = (m: Map<string, number>, pred: (vid: string) => boolean) =>
    [...m.entries()].reduce((s, [vid, x]) => (pred(vid) ? s + x : s), 0)
  const partsFor = (pred: (vid: string) => boolean): [CostParts, CostParts] => [
    { repair: sumWhere(cRep, pred), fuel: sumWhere(cFuel, pred), other: sumWhere(cOther, pred) },
    { repair: sumWhere(pRep, pred), fuel: sumWhere(pFuel, pred), other: sumWhere(pOther, pred) },
  ]
  const [curAll, prevAll] = partsFor(() => true)

  // Umumiy ko'rinish
  const group = (list: Fact[]) => {
    const input: Partial<Record<AttentionKind, { count: number; details: AttentionDetail[] }>> = {}
    for (const f of list) {
      const g = (input[f.kind] ??= { count: 0, details: [] })
      g.count++
      g.details.push({ title: f.title, note: f.note, path: f.path })
    }
    return input
  }
  const attention = buildAttention(group(facts))

  // Filiallar jadvali (2+ filial bo'lsa)
  const byBranch: BranchRow[] = branches.length > 1
    ? branches.map((b: any) => {
        const mine = facts.filter(f => f.branchId === b.id)
        const [c] = partsFor(vid => vMap.get(vid)?.branchId === b.id)
        const rows = kpiRows.filter(r => r.branchIds.includes(b.id))
        return {
          branchId: b.id,
          name: b.name,
          vehicles: vehicles.filter((v: any) => v.branchId === b.id).length,
          critical: mine.filter(f => SEVERITY_OF[f.kind] === 'critical').length,
          warning: mine.filter(f => SEVERITY_OF[f.kind] === 'warning').length,
          cost: c.repair + c.fuel + c.other,
          mechanicAvg: kpiTeam(rows.filter(r => r.role === 'mechanic')).avg,
          driverAvg: kpiTeam(rows.filter(r => r.role === 'driver')).avg,
        }
      })
    : []

  return {
    generatedAt: now.toISOString(),
    month,
    partial: periods.partial,
    branches: branches.map((b: any) => ({ id: b.id, name: b.name })),
    vehicleCount: vehicles.length,
    verdict: overallVerdict(attention),
    attention,
    costs: costSummary(curAll, prevAll),
    kpi: {
      mechanic: kpiTeam(kpiRows.filter(r => r.role === 'mechanic')),
      driver: kpiTeam(kpiRows.filter(r => r.role === 'driver')),
      status: kpi.status,
    },
    byBranch,
    facts: facts.map(f => ({ ...f, branchName: branchName.get(f.branchId) ?? '', kindLabel: KIND_SHORT[f.kind] })),
    kpiRows,
  }
}
