// Xavf radari: aniqlovchilarni yuritadi, yashirilganlarni ayiradi va mashina bo'yicha REJA tuzadi
// ("qaysi mashinani qachongacha ustaga kiritib, bir kirishda nimalarni qilish").
import type { FindingOut } from '../types'
import type { Ctx } from '../context'
import type { DetectorResult, Risk, RiskLevel, RiskReport, VehiclePlan } from './types'
import { documents, engine, engineService, gps, safety, services, stock, tires, warranties, wear } from './detectors'
import { isMoving, modelName } from './rate'

export * from './types'

export const LEVEL_RANK: Record<RiskLevel, number> = { stop: 0, week: 1, month: 2, later: 3 }
/** Shu muddatgacha keladigan ishni ham ertaroq kirishga qo'shish mumkin (ikki marta to'xtatmaslik uchun) */
const BUNDLE_DAYS = 45

export const riskFingerprint = (key: string) => `risk:${key}`

export function sortRisks(xs: Risk[]): Risk[] {
  const conf = { fact: 0, strong: 1, guess: 2 }
  return [...xs].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]
    || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || conf[a.confidence] - conf[b.confidence] || a.key.localeCompare(b.key))
}

/** Yashirilgan: xavfning o'zi, unga mos savol yoki savolning butun turi */
export function isHidden(r: Risk, hidden: Set<string>): boolean {
  if (hidden.has(riskFingerprint(r.key))) return true
  // Bir nechta shinadan bittasi yashirilgan bo'lsa — qolganlari baribir ko'rinadi (every)
  return !!r.hideWith?.length && r.hideWith.every(fp => hidden.has(fp) || hidden.has(`rule:${fp.split('|')[0]}`))
}

export function buildPlans(c: Ctx, all: Risk[]): VehiclePlan[] {
  const byV = new Map<string, Risk[]>()
  for (const r of all) if (r.vehicleId) byV.set(r.vehicleId, [...(byV.get(r.vehicleId) || []), r])
  const plans: VehiclePlan[] = []
  for (const [vid, rs] of byV) {
    const shown = sortRisks(rs.filter(r => r.level !== 'later'))
    const v = c.vehicle.get(vid)
    if (!v || !shown.length) continue
    const dated = shown.filter(r => r.daysLeft != null).sort((a, b) => a.daysLeft! - b.daysLeft!)[0]
    const jobs = shown.filter(r => r.workshop)
    const soon = rs.filter(r => r.level === 'later' && r.workshop && r.daysLeft != null && r.daysLeft <= BUNDLE_DAYS)
    const uniq = (xs: Risk[]) => [...new Set(xs.map(r => r.workshop!))]
    const firstJob = jobs.filter(r => r.dueAt).sort((a, b) => a.dueAt!.getTime() - b.dueAt!.getTime())[0]
    const jobNames = uniq(jobs)
    const alsoSoon = uniq(soon).filter(x => !jobNames.includes(x))
    plans.push({
      vehicleId: vid, plate: v.plate, model: modelName(v), branchId: v.branchId,
      level: shown[0].level as VehiclePlan['level'],
      dueAt: dated?.dueAt ?? null, daysLeft: dated?.daysLeft ?? null, moving: isMoving(c, vid), risks: shown,
      visit: jobNames.length && jobNames.length + alsoSoon.length >= 2
        ? { before: firstJob?.dueAt ?? null, jobs: jobNames, alsoSoon } : null,
    })
  }
  return plans.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]
    || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || b.risks.length - a.risks.length || a.plate.localeCompare(b.plate))
}

export function buildRiskReport(c: Ctx, findings: FindingOut[], hidden: Set<string> = new Set()): RiskReport {
  const detectors: Array<[string, () => DetectorResult]> = [
    ['safety', () => safety(c)], ['documents', () => documents(c)], ['services', () => services(c)], ['wear', () => wear(c)],
    ['tires', () => tires(c)], ['engine', () => engine(c, findings)], ['engineService', () => engineService(c)],
    ['stock', () => stock(c)], ['warranties', () => warranties(c)], ['gps', () => gps(c)],
  ]
  const risks: Risk[] = [], live = new Set<string>(), errors: string[] = []
  let stale = 0
  for (const [name, run] of detectors) {
    try {
      const r = run()
      risks.push(...r.risks); r.live.forEach(k => live.add(k)); stale += r.stale
    } catch (e: any) { errors.push(`${name}: ${e?.message || e}`) }
  }
  const visible = risks.filter(r => !isHidden(r, hidden))
  const shown = sortRisks(visible.filter(r => r.level !== 'later'))
  return { risks: shown, plans: buildPlans(c, visible), org: shown.filter(r => !r.vehicleId), live, stale, errors }
}
