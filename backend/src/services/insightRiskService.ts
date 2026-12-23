// Xavf radari orkestratsiyasi: pure hisobot → jurnal (oldi olindimi?) → filialga xabar.
// Tenant: hamma so'rov orgId bilan; mashina faqat resolveInsightScope filiallaridan.
import { prisma } from '../lib/prisma'
import { AppError } from '../middleware/errorHandler'
import { buildCtx, fmtDate, type Ctx } from '../lib/insights/context'
import type { FindingOut, Snapshot } from '../lib/insights/types'
import { buildRiskReport, riskFingerprint, type RiskReport } from '../lib/insights/risk'
import { decideOutcome, trackRecord, type TrackRecord } from '../lib/insights/risk/outcomes'
import { engineEventAfter, renewedAt } from '../lib/insights/risk/detectors'
import { applyAccuracy } from '../lib/insights/accuracy'
import type { InsightScope } from './insightsService'

const TRACK_DAYS = 90
const db = () => prisma as any

export async function hiddenSet(orgId: string): Promise<Set<string>> {
  const rows = await db().insightDismissal.findMany({
    where: { orgId, OR: [{ until: null }, { until: { gt: new Date() } }] }, select: { fingerprint: true },
  })
  return new Set(rows.map((r: any) => r.fingerprint))
}

export async function riskReport(orgId: string, snap: Snapshot, findings: FindingOut[]): Promise<{ c: Ctx; rep: RiskReport }> {
  const c = buildCtx(snap)
  // Ko'p yanglishgan qoida dvigatel belgisi sifatida olinmaydi — hamma chaqiruvchida bir xil
  const { ruleAccuracyMap } = await import('./insightVerdicts')
  const acc = await ruleAccuracyMap(orgId).catch(() => new Map())
  const rep = buildRiskReport(c, applyAccuracy(findings, acc), await hiddenSet(orgId))
  if (rep.errors.length) console.error('[Radar] aniqlovchi xatolari:', rep.errors)
  return { c, rep }
}

/** Jurnalni yangilaydi. FAQAT butun tashkilot ko'rinishida; aniqlovchi xato bergan bo'lsa — tegilmaydi (yolg'on "hal bo'ldi" chiqmasin) */
export async function syncForecasts(scope: InsightScope, c: Ctx, rep: RiskReport): Promise<void> {
  if (scope.narrowed || rep.errors.length) return
  const { orgId } = scope
  const open: any[] = await db().insightForecast.findMany({ where: { orgId, status: 'open' } })
  const byKey = new Map(open.map(r => [r.key, r]))
  const ops: any[] = []
  const fresh = rep.risks.filter(r => !byKey.has(r.key))
  if (fresh.length) {
    await db().insightForecast.createMany({
      data: fresh.map(r => ({ orgId, key: r.key, kind: r.kind, vehicleId: r.vehicleId, title: `${r.plate ? `${r.plate} — ` : ''}${r.title}`.slice(0, 300), level: r.level, firstDueAt: r.dueAt, dueAt: r.dueAt })),
      skipDuplicates: true,
    })
    // Belgilar yo'qolib, yana paydo bo'lgan xavf (kaliti o'sha) — yangi ogohlantirish sifatida qayta ochiladi
    for (const r of fresh) ops.push(db().insightForecast.updateMany({
      where: { orgId, key: r.key, status: { not: 'open' } },
      data: { status: 'open', level: r.level, firstSeenAt: new Date(), firstDueAt: r.dueAt, dueAt: r.dueAt, closedAt: null, announcedAt: null, sentAt: null, sentById: null },
    }))
  }
  for (const r of rep.risks) {
    const row = byKey.get(r.key)
    if (!row) continue
    const moved = (row.dueAt ? new Date(row.dueAt).toDateString() : '') !== (r.dueAt ? r.dueAt.toDateString() : '')
    // Muddati o'tgan bo'lsa sana suzib yurmaydi — "kechikdi" to'g'ri hisoblansin
    const past = row.dueAt && new Date(row.dueAt) < c.now
    if (row.level !== r.level || (moved && !past)) ops.push(db().insightForecast.update({ where: { id: row.id }, data: { level: r.level, ...(!past && { dueAt: r.dueAt }) } }))
  }
  for (const row of open) {
    if (rep.live.has(row.key)) continue
    const v = row.vehicleId ? c.vehicle.get(row.vehicleId) : null
    const doneAt = renewedAt(c, row)
    const status = decideOutcome(row, {
      doneAt, vehicleActive: !row.vehicleId || v?.status === 'active', engineEvent: !!row.vehicleId && engineEventAfter(c, row.vehicleId, new Date(row.firstSeenAt)),
    })
    ops.push(db().insightForecast.updateMany({ where: { id: row.id, orgId, status: 'open' }, data: { status, closedAt: new Date() } }))
  }
  for (let i = 0; i < ops.length; i += 50) await prisma.$transaction(ops.slice(i, i + 50))
}

export interface RiskPayload {
  plans: RiskReport['plans']; org: RiskReport['org']; stale: number
  counts: { stop: number; week: number; month: number }
  track: TrackRecord
  journal: Array<{ title: string; status: string; closedAt: string }>
  sent: Record<string, string>
}

export async function riskPayload(scope: InsightScope, snap: Snapshot, findings: FindingOut[]): Promise<RiskPayload> {
  const { c, rep } = await riskReport(scope.orgId, snap, findings)
  await syncForecasts(scope, c, rep).catch(e => console.error('[Radar] jurnal xato:', e?.message))
  const since = new Date(Date.now() - TRACK_DAYS * 86400000)
  const rows: any[] = await db().insightForecast.findMany({
    where: { orgId: scope.orgId, OR: [{ status: 'open' }, { closedAt: { gte: since } }] },
    select: { key: true, title: true, status: true, firstSeenAt: true, closedAt: true, sentAt: true, vehicleId: true }, orderBy: { closedAt: 'desc' },
  }).catch(() => [])
  const mine = scope.narrowed ? rows.filter(r => r.vehicleId && c.vehicle.has(r.vehicleId)) : rows
  const cars = (l: string) => rep.plans.filter(p => p.level === l).length
  return {
    plans: rep.plans, org: rep.org, stale: rep.stale,
    counts: { stop: cars('stop'), week: cars('week'), month: cars('month') },
    track: trackRecord(mine, TRACK_DAYS),
    journal: mine.filter(r => ['prevented', 'late', 'happened'].includes(r.status)).slice(0, 20).map(r => ({ title: r.title, status: r.status, closedAt: new Date(r.closedAt).toISOString() })),
    sent: Object.fromEntries(mine.filter(r => r.status === 'open' && r.sentAt).map(r => [r.key, new Date(r.sentAt).toISOString()])),
  }
}

/** Mashina xavflarini filial mas'uliga yuborish (sayt + Telegram). Matn serverda, HOZIRGI hisobdan tuziladi */
export async function sendPlan(user: { id: string }, scope: InsightScope, snap: Snapshot, findings: FindingOut[], vehicleId: string) {
  const { rep } = await riskReport(scope.orgId, snap, findings)
  const p = rep.plans.find(x => x.vehicleId === vehicleId)
  if (!p || !scope.branchIds.includes(p.branchId)) throw new AppError("Bu mashinada hozir ochiq xavf yo'q", 404)
  const { branchResponsibles, telegram } = await import('./insightRequestsService')
  const users = await branchResponsibles(p.branchId)
  if (!users.length) throw new AppError("Bu filialda mas'ul xodim yo'q — avval filial rahbari yoki operator qo'shing", 400)
  const head = p.level === 'stop' ? "Hozir yo'lga chiqarmang" : p.dueAt && (p.daysLeft ?? 0) <= 0 ? 'Hoziroq bajaring' : p.dueAt ? `${fmtDate(p.dueAt)} gacha bajaring` : 'Rejaga oling'
  const lines = p.risks.map(r => `• ${r.title}. ${r.todo}`)
  await db().notification.createMany({
    data: users.map((uid: string) => ({ userId: uid, title: `${p.plate}: ${head}`, message: lines.join('\n').slice(0, 1000), type: 'warning', link: `/vehicles/${p.vehicleId}` })),
  })
  const esc = (s: string) => s.replace(/[<>&]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]!))
  await telegram(users, `⚠️ <b>${esc(p.plate)}</b> — ${esc(head)}\n\n${esc(lines.join('\n')).slice(0, 3000)}`)
  await db().insightForecast.updateMany({
    where: { orgId: scope.orgId, key: { in: p.risks.map(r => r.key) }, status: 'open' }, data: { sentAt: new Date(), sentById: user.id },
  })
  return { users: users.length }
}

/** "Kuzatilmasin": faqat shu sikl yashirinadi — keyingi muddatda robot yana aytadi */
export async function dismissRisk(user: { id: string }, scope: InsightScope, snap: Snapshot, findings: FindingOut[], body: any) {
  const reason = String(body?.reason || '').trim()
  if (reason.length < 3) throw new AppError('Sababni yozing (kamida 3 harf)', 400)
  const days = Number(body?.days)
  if (![7, 30, 90].includes(days)) throw new AppError("Muddat noto'g'ri", 400)
  const { rep } = await riskReport(scope.orgId, snap, findings)
  const r = rep.risks.find(x => x.key === String(body?.key || ''))
  if (!r) throw new AppError("Bu xavf endi yo'q — sahifani yangilang", 404)
  await db().insightDismissal.create({
    data: {
      orgId: scope.orgId, fingerprint: riskFingerprint(r.key), ruleKey: `risk.${r.kind}`, vehicleId: r.vehicleId,
      title: `${r.plate ? `${r.plate} — ` : ''}${r.title}`.slice(0, 300), reason: reason.slice(0, 500),
      until: new Date(Date.now() + days * 86400000), createdById: user.id,
    },
  })
  return { ok: true }
}

/** Kunlik cron: jurnal + YANGI jiddiy xavflar haqida adminga BITTA sayt ichidagi xabar (Telegram emas — foydalanuvchi qarori) */
export async function dailyRadar(scope: InsightScope, snap: Snapshot, findings: FindingOut[]): Promise<number> {
  const { c, rep } = await riskReport(scope.orgId, snap, findings)
  await syncForecasts(scope, c, rep)
  const rows: any[] = await db().insightForecast.findMany({
    where: { orgId: scope.orgId, status: 'open', announcedAt: null, level: { in: ['stop', 'week'] }, key: { in: rep.risks.map(r => r.key) } },
    select: { id: true, title: true, level: true }, orderBy: { level: 'asc' },
  })
  if (!rows.length) return 0
  // Ikki jarayon birga yursa ham xabar bitta: avval belgilaymiz, faqat belgilagan yuboradi
  const mark = await db().insightForecast.updateMany({ where: { id: { in: rows.map(r => r.id) }, announcedAt: null }, data: { announcedAt: new Date() } })
  if (!mark.count) return 0
  const { orgAdmins } = await import('./insightRequestsService')
  const admins = await orgAdmins(scope.orgId)
  const stop = rows.filter(r => r.level === 'stop').length
  await db().notification.createMany({
    data: admins.map((uid: string) => ({
      userId: uid, type: 'warning', link: '/insights',
      title: stop ? `Robot: ${stop} ta holatda mashina yo'lga chiqmasligi kerak` : `Robot: shu hafta ${rows.length} ta xavf kutilmoqda`,
      message: rows.slice(0, 5).map(r => r.title).join('; ').slice(0, 900) + (rows.length > 5 ? ` va yana ${rows.length - 5} ta` : ''),
    })),
  })
  return rows.length
}
