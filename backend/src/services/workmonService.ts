// Xodimlar faolligi (ishxona kompyuterlari) — servis. Hisob qoidalari: lib/workmon (pure, testlangan).
// Tenant: har so'rov orgId bilan; agent faqat o'z qurilmasi (token) doirasida yozadi.

import crypto from 'crypto'
import { prisma } from '../lib/prisma'
import { AppError } from '../middleware/errorHandler'
import { WorkSchedule, DEFAULT_SCHEDULE, validateSchedule, UZT_OFFSET_MS } from '../lib/workmon/schedule'
import { cleanBatch, generateCode } from '../lib/workmon/ingest'
import { summarizeDay, liveStatus, lateMinutes, DaySummary, LiveStatus, MinuteRow } from '../lib/workmon/day'

const db = prisma as any
const CODE_TTL_MS = 24 * 3600 * 1000

export const CONSENT_TEXT =
  "Men ushbu ish kompyuterida ish vaqtida faolligim (kompyuterdan foydalanish vaqti, ishlatilgan " +
  "dasturlar va sayt nomlari) yozib borilishidan xabardorman va roziman. Klaviatura matni, parollar, " +
  "ekran rasmlari va yozishmalar yozilmaydi."

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
const randomCode = () => generateCode(() => crypto.randomInt(0, 1_000_000) / 1_000_000)

export async function loadSchedule(orgId: string): Promise<WorkSchedule> {
  const s = await db.workmonSetting.findUnique({ where: { orgId } })
  if (!s) return { ...DEFAULT_SCHEDULE }
  return {
    workStart: s.workStart, workEnd: s.workEnd, lunchStart: s.lunchStart, lunchEnd: s.lunchEnd,
    workDays: s.workDays, idleSec: s.idleSec, trackTitles: s.trackTitles, retentionDays: s.retentionDays,
  }
}

/** Agentga beriladigan sozlama (faqat kerakli maydonlar). */
function agentConfig(s: WorkSchedule) {
  return {
    workStart: s.workStart, workEnd: s.workEnd, lunchStart: s.lunchStart ?? '', lunchEnd: s.lunchEnd ?? '',
    workDays: s.workDays.join(','), idleSec: s.idleSec, trackTitles: s.trackTitles,
  }
}

// ─── Agent ───────────────────────────────────────────────────────────────────

export async function agentRegister(body: any) {
  const code = String(body?.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length !== 6) throw new AppError("Ulanish kodi 6 belgidan iborat bo'lishi kerak", 400)
  if (body?.consent !== true) throw new AppError('Rozilik belgilanmagan', 400)
  const device = await db.workmonDevice.findUnique({ where: { code } })
  if (!device || !device.codeExpiresAt || new Date(device.codeExpiresAt) < new Date()) {
    throw new AppError("Kod topilmadi yoki muddati o'tgan. Admindan yangi kod so'rang.", 404)
  }
  const token = crypto.randomBytes(32).toString('hex')
  await db.workmonDevice.update({
    where: { id: device.id },
    data: {
      tokenHash: sha256(token), code: null, codeExpiresAt: null, status: 'active', stoppedAt: null,
      hostname: String(body.hostname ?? '').slice(0, 80) || null,
      windowsUser: String(body.windowsUser ?? '').slice(0, 80) || null,
      agentVersion: String(body.version ?? '').slice(0, 20) || null,
      consentAt: new Date(), consentText: CONSENT_TEXT, lastSeenAt: new Date(),
    },
  })
  return { token, employeeName: device.employeeName, config: agentConfig(await loadSchedule(device.orgId)) }
}

/** Authorization: Device <token> → faol qurilma. */
export async function agentDevice(header: string | undefined) {
  const m = /^Device\s+([a-f0-9]{64})$/i.exec(String(header ?? '').trim())
  if (!m) throw new AppError('Qurilma tokeni yo\'q', 401)
  const device = await db.workmonDevice.findUnique({ where: { tokenHash: sha256(m[1].toLowerCase()) } })
  if (!device || device.status !== 'active') throw new AppError('Qurilma ulanmagan yoki o\'chirilgan', 401)
  return device
}

export async function agentConfigFor(device: any) {
  await db.workmonDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } })
  return { employeeName: device.employeeName, config: agentConfig(await loadSchedule(device.orgId)) }
}

export async function agentIngest(device: any, body: any) {
  const schedule = await loadSchedule(device.orgId)
  const rows = cleanBatch(body?.minutes, schedule, new Date())
  if (rows.length) {
    await db.workmonMinute.createMany({
      data: rows.map(r => ({ deviceId: device.id, orgId: device.orgId, ...r })),
      skipDuplicates: true,
    })
  }
  await db.workmonDevice.update({
    where: { id: device.id },
    data: { lastSeenAt: new Date(), ...(body?.version ? { agentVersion: String(body.version).slice(0, 20) } : {}) },
  })
  return { accepted: rows.length, config: agentConfig(schedule) }
}

/** Xodimning o'zi kuzatuvni to'xtatdi (ixtiyoriylik) — admin buni ko'radi. */
export async function agentStop(device: any) {
  await db.workmonDevice.update({
    where: { id: device.id },
    data: { status: 'stopped', stoppedAt: new Date(), tokenHash: null },
  })
  return { stopped: true }
}

// ─── Admin: qurilmalar ───────────────────────────────────────────────────────

const deviceDto = (d: any) => ({
  id: d.id, employeeName: d.employeeName, note: d.note, status: d.status,
  code: d.code && d.codeExpiresAt && new Date(d.codeExpiresAt) > new Date() ? d.code : null,
  codeExpiresAt: d.codeExpiresAt, hostname: d.hostname, windowsUser: d.windowsUser, agentVersion: d.agentVersion,
  consentAt: d.consentAt, stoppedAt: d.stoppedAt, lastSeenAt: d.lastSeenAt, createdAt: d.createdAt,
})

export async function listDevices(orgId: string) {
  const rows = await db.workmonDevice.findMany({ where: { orgId }, orderBy: { employeeName: 'asc' } })
  return rows.map(deviceDto)
}

async function ownDevice(orgId: string, id: string) {
  const d = await db.workmonDevice.findFirst({ where: { id, orgId } })
  if (!d) throw new AppError('Kompyuter topilmadi', 404)
  return d
}

export async function createDevice(orgId: string, userId: string, body: any) {
  const employeeName = String(body?.employeeName ?? '').trim().slice(0, 80)
  if (employeeName.length < 2) throw new AppError('Xodim ismini kiriting', 400)
  const d = await db.workmonDevice.create({
    data: {
      orgId, employeeName, note: String(body?.note ?? '').trim().slice(0, 120) || null,
      code: randomCode(), codeExpiresAt: new Date(Date.now() + CODE_TTL_MS), createdById: userId,
    },
  })
  return deviceDto(d)
}

export async function updateDevice(orgId: string, id: string, body: any) {
  await ownDevice(orgId, id)
  const data: any = {}
  if (body?.employeeName !== undefined) {
    const n = String(body.employeeName).trim().slice(0, 80)
    if (n.length < 2) throw new AppError('Xodim ismini kiriting', 400)
    data.employeeName = n
  }
  if (body?.note !== undefined) data.note = String(body.note).trim().slice(0, 120) || null
  return deviceDto(await db.workmonDevice.update({ where: { id }, data }))
}

/** Yangi ulanish kodi (qayta o'rnatish yoki boshqa kompyuterga ko'chirish). Eski token bekor bo'ladi. */
export async function newCode(orgId: string, id: string) {
  await ownDevice(orgId, id)
  return deviceDto(await db.workmonDevice.update({
    where: { id },
    data: { code: randomCode(), codeExpiresAt: new Date(Date.now() + CODE_TTL_MS), tokenHash: null, status: 'pending' },
  }))
}

export async function revokeDevice(orgId: string, id: string) {
  await ownDevice(orgId, id)
  return deviceDto(await db.workmonDevice.update({
    where: { id }, data: { status: 'revoked', tokenHash: null, code: null, codeExpiresAt: null },
  }))
}

/** Kompyuter va UNING yozuvlari o'chiriladi (aniq scope: shu deviceId). */
export async function deleteDevice(orgId: string, id: string) {
  await ownDevice(orgId, id)
  const { count } = await db.workmonMinute.deleteMany({ where: { deviceId: id, orgId } })
  await db.workmonDevice.delete({ where: { id } })
  return { deleted: true, minutes: count }
}

// ─── Admin: sozlama ──────────────────────────────────────────────────────────

export async function saveSchedule(orgId: string, body: any): Promise<WorkSchedule> {
  const s: WorkSchedule = {
    workStart: String(body?.workStart ?? ''),
    workEnd: String(body?.workEnd ?? ''),
    lunchStart: body?.lunchStart ? String(body.lunchStart) : null,
    lunchEnd: body?.lunchEnd ? String(body.lunchEnd) : null,
    workDays: Array.isArray(body?.workDays) ? [...new Set(body.workDays.map(Number))].sort() as number[] : [],
    idleSec: Math.round(Number(body?.idleSec)),
    trackTitles: body?.trackTitles === true,
    retentionDays: Math.round(Number(body?.retentionDays)),
  }
  const err = validateSchedule(s)
  if (err) throw new AppError(err, 400)
  await db.workmonSetting.upsert({ where: { orgId }, create: { orgId, ...s }, update: s })
  return s
}

// ─── Admin: hisobotlar ───────────────────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function todayUz(now = new Date()): string {
  return new Date(now.getTime() + UZT_OFFSET_MS).toISOString().slice(0, 10)
}

function dayBounds(date: string): { start: Date; end: Date } {
  if (!DATE_RE.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) throw new AppError("Sana noto'g'ri (YYYY-MM-DD)", 400)
  const start = new Date(Date.parse(`${date}T00:00:00Z`) - UZT_OFFSET_MS)
  return { start, end: new Date(start.getTime() + 86400000) }
}

export interface PersonDay {
  deviceId: string
  employeeName: string
  deviceStatus: string
  live: LiveStatus | null
  lateMin: number | null
  summary: DaySummary
  topApps: Array<{ label: string; category: string; minutes: number }>
}

export async function overview(orgId: string, date: string) {
  const { start, end } = dayBounds(date)
  const isToday = date === todayUz()
  const [schedule, devices] = await Promise.all([
    loadSchedule(orgId),
    db.workmonDevice.findMany({ where: { orgId, status: { in: ['active', 'stopped'] } }, orderBy: { employeeName: 'asc' } }),
  ])
  const minutes: Array<MinuteRow & { deviceId: string }> = devices.length
    ? await db.workmonMinute.findMany({
        where: { orgId, deviceId: { in: devices.map((d: any) => d.id) }, minute: { gte: start, lt: end } },
        select: { deviceId: true, minute: true, activeSec: true, app: true, domain: true },
        take: 200000,
      })
    : []
  const now = new Date()
  const people: PersonDay[] = devices.map((d: any) => {
    const rows = minutes.filter(m => m.deviceId === d.id)
    const summary = summarizeDay(rows, schedule)
    return {
      deviceId: d.id,
      employeeName: d.employeeName,
      deviceStatus: d.status,
      live: isToday ? (d.status === 'active' ? liveStatus(rows, now, d.lastSeenAt) : 'offline') : null,
      lateMin: lateMinutes(summary.firstSeen, schedule),
      summary: { ...summary, apps: [], sites: [], timeline: summary.timeline },
      topApps: [...summary.sites.map(s => ({ label: s.label, category: s.category, minutes: s.minutes })),
        ...summary.apps.filter(a => !['chrome', 'msedge', 'firefox', 'opera', 'browser'].includes(a.key))
          .map(a => ({ label: a.label, category: a.category, minutes: a.minutes }))]
        .sort((a, b) => b.minutes - a.minutes).slice(0, 3),
    }
  })
  const withData = people.filter(p => p.summary.presentMin > 0)
  return {
    date, isToday, schedule,
    totals: {
      devices: people.length,
      active: people.filter(p => p.live === 'active').length,
      idle: people.filter(p => p.live === 'idle').length,
      offline: people.filter(p => p.live === 'offline').length,
      came: withData.length,
      late: people.filter(p => (p.lateMin ?? 0) > 0).length,
      avgActiveMin: withData.length ? Math.round(withData.reduce((s, p) => s + p.summary.activeMin, 0) / withData.length) : null,
      distractionMin: withData.reduce((s, p) => s + p.summary.distractionMin, 0),
    },
    people,
  }
}

export async function personDay(orgId: string, deviceId: string, date: string) {
  const device = await ownDevice(orgId, deviceId)
  const { start, end } = dayBounds(date)
  const schedule = await loadSchedule(orgId)
  const rows = await db.workmonMinute.findMany({
    where: { orgId, deviceId, minute: { gte: start, lt: end } },
    select: { minute: true, activeSec: true, app: true, domain: true, title: true },
    orderBy: { minute: 'asc' },
  })
  const summary = summarizeDay(rows, schedule)

  // Oxirgi 7 kun trendi (faol daqiqalar)
  const weekStart = new Date(start.getTime() - 6 * 86400000)
  const week = await db.workmonMinute.findMany({
    where: { orgId, deviceId, minute: { gte: weekStart, lt: end } },
    select: { minute: true, activeSec: true },
  })
  const trend = Array.from({ length: 7 }, (_, i) => {
    const ds = new Date(weekStart.getTime() + i * 86400000)
    const de = new Date(ds.getTime() + 86400000)
    const inDay = week.filter((w: any) => w.minute >= ds && w.minute < de)
    return {
      date: new Date(ds.getTime() + UZT_OFFSET_MS).toISOString().slice(0, 10),
      activeMin: Math.round(inDay.reduce((s: number, w: any) => s + w.activeSec, 0) / 60),
      presentMin: inDay.length,
    }
  })

  // Sarlavhalar (faqat sozlamada yoqilgan bo'lsa yig'ilgan): eng ko'p uchraganlari
  const titles = new Map<string, number>()
  for (const r of rows) if (r.title && r.activeSec > 0) titles.set(r.title, (titles.get(r.title) ?? 0) + r.activeSec)
  const topTitles = [...titles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)
    .map(([title, sec]) => ({ title, minutes: Math.round(sec / 60) })).filter(t => t.minutes > 0)

  return {
    device: deviceDto(device),
    date,
    schedule,
    live: date === todayUz() && device.status === 'active' ? liveStatus(rows, new Date(), device.lastSeenAt) : null,
    lateMin: lateMinutes(summary.firstSeen, schedule),
    summary,
    trend,
    topTitles,
  }
}

/** Saqlash muddati o'tgan yozuvlarni o'chirish (kunlik cron). Aniq scope: org + sana. */
export async function cleanupWorkmon(): Promise<number> {
  const orgs = await db.workmonDevice.findMany({ distinct: ['orgId'], select: { orgId: true } })
  let total = 0
  for (const { orgId } of orgs) {
    const s = await loadSchedule(orgId)
    const cutoff = new Date(Date.now() - s.retentionDays * 86400000)
    const { count } = await db.workmonMinute.deleteMany({ where: { orgId, minute: { lt: cutoff } } })
    total += count
  }
  return total
}
