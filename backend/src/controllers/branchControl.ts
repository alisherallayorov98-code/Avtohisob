// Filial nazorati (rahbar kabineti) — API va Excel hisobot.
import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import { AuthRequest, successResponse } from '../types'
import { AppError } from '../middleware/errorHandler'
import { getOrgFilter, applyNarrowedBranchFilter, resolveOrgId } from '../lib/orgFilter'
import { formatUzDate, formatUzDateTime } from '../lib/dateFormat'
import { isValidMonth } from '../lib/fleetKpi/period'
import { buildControl, ControlData } from '../services/branchControlService'

const ADMIN_ROLES = ['admin', 'super_admin']

/** Ko'rish doirasi: filial rahbari/menejer — o'z filiali; admin — tashkilot (ixtiyoriy ?branchId bilan). */
async function scope(req: AuthRequest): Promise<{ orgId: string; branchIds: string[]; isAdmin: boolean }> {
  const user = req.user!
  const orgId = await resolveOrgId(user)
  if (!orgId) throw new AppError('Tashkilot aniqlanmadi', 400)
  const filter = await getOrgFilter(user)
  const requested = typeof req.query.branchId === 'string' && req.query.branchId ? req.query.branchId : undefined
  const v = applyNarrowedBranchFilter(filter, requested)
  let branchIds: string[]
  if (typeof v === 'string') branchIds = [v]
  else if (v && Array.isArray(v.in)) branchIds = v.in
  else throw new AppError('Filial aniqlanmadi', 400) // filter "none" (super_admin) — tashkilotsiz ko'rinish yo'q
  if (branchIds.length === 0) throw new AppError('Filial biriktirilmagan', 400)
  return { orgId, branchIds, isAdmin: ADMIN_ROLES.includes(user.role) }
}

function monthQuery(req: AuthRequest): string | undefined {
  const m = req.query.month
  if (m === undefined || m === '') return undefined
  if (!isValidMonth(m)) throw new AppError("Oy formati noto'g'ri (YYYY-MM)", 400)
  return m
}

/** GET /api/branch-control — ekran uchun (to'liq ro'yxatlarsiz). */
export async function getControl(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const s = await scope(req)
    const data = await buildControl({ ...s, month: monthQuery(req) })
    const { facts: _f, kpiRows: _k, ...screen } = data
    res.json(successResponse({ ...screen, isAdmin: s.isAdmin }))
  } catch (err) { next(err) }
}

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

function styleHeader(ws: ExcelJS.Worksheet) {
  const row = ws.getRow(1)
  row.font = { bold: true }
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
}

export function buildWorkbook(d: ControlData): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'AvtoHisob'
  const money = '# ##0'
  const branchTitle = d.branches.length === 1 ? d.branches[0].name : `${d.branches.length} ta filial`

  // 1. Xulosa
  const s = wb.addWorksheet('Xulosa')
  s.columns = [{ width: 42 }, { width: 22 }]
  const add = (a: string, b?: string | number | null, opts: { bold?: boolean; fmt?: string } = {}) => {
    const r = s.addRow([a, b ?? ''])
    if (opts.bold) r.font = { bold: true }
    if (opts.fmt) r.getCell(2).numFmt = opts.fmt
    return r
  }
  add(`Filial nazorati — ${branchTitle}`, null, { bold: true }).font = { bold: true, size: 14 }
  add(`Davr: ${monthName(d.month)}${d.partial ? ` (${formatUzDate(d.generatedAt)} holatiga)` : ''}`)
  add(`Tuzilgan: ${formatUzDateTime(d.generatedAt)}`)
  add('')
  add('Holat', d.verdict.text, { bold: true })
  add('Mashinalar soni', d.vehicleCount)
  add('')
  add('XARAJAT', null, { bold: true })
  add("Ta'mir (tasdiqlangan)", d.costs.repair, { fmt: money })
  add("Yoqilg'i", d.costs.fuel, { fmt: money })
  add('Boshqa xarajatlar', d.costs.other, { fmt: money })
  add('Jami', d.costs.total, { bold: true, fmt: money })
  add(d.partial ? "O'tgan oyning shu davri" : "O'tgan oy", d.costs.prevTotal, { fmt: money })
  add("O'zgarish", d.costs.changePct === null ? '—' : `${d.costs.changePct > 0 ? '+' : ''}${d.costs.changePct}%`)
  add('')
  add(`KPI (${d.kpi.status === 'closed' ? 'yakuniy' : 'jonli'})`, null, { bold: true })
  add('Mexaniklar — o\'rtacha ball', d.kpi.mechanic.avg ?? '—')
  add('Mexaniklar — past ballilar (50 dan past)', d.kpi.mechanic.low)
  add('Haydovchilar — o\'rtacha ball', d.kpi.driver.avg ?? '—')
  add('Haydovchilar — past ballilar (50 dan past)', d.kpi.driver.low)
  add('')
  add('DIQQAT TALAB QILADI', null, { bold: true })
  if (d.attention.length === 0) add('Masala yo\'q')
  for (const a of d.attention) add(a.label, a.count)

  // 2. Masalalar (to'liq ro'yxat)
  const f = wb.addWorksheet('Diqqat talab qiladi')
  f.columns = [
    { header: 'Turi', key: 'kind', width: 26 },
    { header: 'Mashina / xodim', key: 'title', width: 24 },
    { header: 'Izoh', key: 'note', width: 60 },
    ...(d.branches.length > 1 ? [{ header: 'Filial', key: 'branch', width: 22 }] : []),
  ]
  styleHeader(f)
  for (const x of d.facts) f.addRow({ kind: x.kindLabel, title: x.title, note: x.note ?? '', branch: x.branchName })
  if (d.facts.length === 0) f.addRow({ kind: 'Masala yo\'q' })

  // 3. KPI
  const k = wb.addWorksheet('KPI')
  k.columns = [
    { header: 'Rol', key: 'role', width: 12 },
    { header: 'Ism', key: 'name', width: 28 },
    { header: 'Mashina(lar)', key: 'veh', width: 22 },
    { header: 'Ball', key: 'score', width: 8 },
    { header: "Ko'rsatkichlar", key: 'items', width: 90 },
  ]
  styleHeader(k)
  for (const r of d.kpiRows) {
    k.addRow({
      role: r.role === 'mechanic' ? 'Mexanik' : 'Haydovchi',
      name: r.name,
      veh: r.vehicles.join(', '),
      score: r.score ?? '—',
      items: r.items.filter(i => i.weight > 0)
        .map(i => `${i.label}: ${i.value === null ? "ma'lumot yo'q" : `${i.value}${i.unit === '%' ? '%' : ` ${i.unit}`}`}`)
        .join(' · '),
    })
  }
  if (d.kpiRows.length === 0) k.addRow({ role: '—', name: 'KPI ma\'lumoti yo\'q' })

  // 4. Filiallar (2+ bo'lsa)
  if (d.byBranch.length > 0) {
    const b = wb.addWorksheet('Filiallar')
    b.columns = [
      { header: 'Filial', key: 'name', width: 26 },
      { header: 'Mashinalar', key: 'vehicles', width: 12 },
      { header: 'Shoshilinch', key: 'critical', width: 12 },
      { header: "E'tibor", key: 'warning', width: 10 },
      { header: "Xarajat (so'm)", key: 'cost', width: 18 },
      { header: 'Mexanik KPI', key: 'm', width: 12 },
      { header: 'Haydovchi KPI', key: 'd', width: 14 },
    ]
    styleHeader(b)
    for (const r of d.byBranch) {
      b.addRow({ ...r, m: r.mechanicAvg ?? '—', d: r.driverAvg ?? '—' })
    }
    b.getColumn('cost').numFmt = money
  }
  return wb
}

/** GET /api/branch-control/report.xlsx?month=&branchId= */
export async function getControlReport(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const s = await scope(req)
    const data = await buildControl({ ...s, month: monthQuery(req) })
    const wb = buildWorkbook(data)
    const name = data.branches.length === 1 ? data.branches[0].name : 'filiallar'
    const safe = name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`nazorat_${safe}_${data.month}.xlsx`)}`)
    await wb.xlsx.write(res)
    res.end()
  } catch (err) { next(err) }
}
