// Kunlik xulosa — rahbar bir qarashda tushunadigan ko'rinish.
// Daqiqa yozuvi = kompyuter yoqiq va agent ishlagan daqiqa. activeSec — sichqoncha/klaviatura faol soniyalar.

import { categorize, appLabel, normalizeApp, Category } from './classify'
import { WorkSchedule, parseHHMM, uzLocal, isWorkTime } from './schedule'

export interface MinuteRow {
  minute: Date | string
  activeSec: number
  app: string
  domain?: string | null
  title?: string | null
}

export type LiveStatus = 'active' | 'idle' | 'offline'

/**
 * Hozirgi holat. Agent daqiqani tugagach yopadi va har 60 soniyada yuboradi — oxirgi yozuv
 * odatda 1–3 daqiqa kechikadi. Shuning uchun:
 *  - "yoqiqmi" — agentning oxirgi aloqasi (lastSeenAt, har yuborishda yangilanadi) 3 daqiqadan yangi bo'lsa;
 *  - "ishlayaptimi" — oxirgi 4 daqiqadagi yozuvlarda faollik bo'lsa, aks holda — bo'sh.
 */
export function liveStatus(rows: MinuteRow[], now: Date, lastSeenAt?: Date | string | null): LiveStatus {
  const seen = lastSeenAt ? new Date(lastSeenAt).getTime() : NaN
  const lastRow = rows.reduce((m, r) => Math.max(m, +new Date(r.minute)), 0)
  const lastContact = Number.isFinite(seen) ? Math.max(seen, lastRow) : lastRow
  if (!lastContact || now.getTime() - lastContact > 3 * 60000) return 'offline'
  const recent = rows.filter(r => now.getTime() - +new Date(r.minute) <= 4 * 60000)
  return recent.some(r => r.activeSec >= 10) ? 'active' : 'idle'
}

export interface UsageItem { key: string; label: string; category: Category; minutes: number }

export type SlotState = 'active' | 'idle' | 'off'
export interface Slot { start: string; state: SlotState; activeMin: number; presentMin: number }

export interface DaySummary {
  firstSeen: string | null
  lastSeen: string | null
  /** Kompyuter yoqiq bo'lgan (agent ishlagan) daqiqalar */
  presentMin: number
  activeMin: number
  idleMin: number
  workMin: number
  distractionMin: number
  neutralMin: number
  /** Faollik ulushi (faol / yoqiq), % */
  activePct: number | null
  apps: UsageItem[]
  sites: UsageItem[]
  timeline: Slot[]
}

const SLOT_MIN = 30

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

/**
 * @param rows bitta kompyuterning bitta kundagi daqiqalari
 */
export function summarizeDay(rows: MinuteRow[], s: WorkSchedule): DaySummary {
  const list = rows
    .map(r => ({ ...r, t: new Date(r.minute), activeSec: Math.max(0, Math.min(60, r.activeSec)) }))
    .filter(r => Number.isFinite(r.t.getTime()))
    .sort((a, b) => a.t.getTime() - b.t.getTime())

  let activeSec = 0
  const cat: Record<Category, number> = { work: 0, distraction: 0, neutral: 0 }
  const apps = new Map<string, UsageItem>()
  const sites = new Map<string, UsageItem>()

  for (const r of list) {
    activeSec += r.activeSec
    if (r.activeSec <= 0) continue
    const c = categorize(r.app, r.domain)
    cat[c] += r.activeSec
    const appKey = normalizeApp(r.app)
    const a = apps.get(appKey) ?? { key: appKey, label: appLabel(appKey), category: categorize(r.app, null), minutes: 0 }
    a.minutes += r.activeSec
    apps.set(appKey, a)
    if (r.domain) {
      const s2 = sites.get(r.domain) ?? { key: r.domain, label: r.domain, category: categorize(r.app, r.domain), minutes: 0 }
      s2.minutes += r.activeSec
      sites.set(r.domain, s2)
    }
  }

  const toMin = (sec: number) => Math.round(sec / 60)
  const finalize = (m: Map<string, UsageItem>) =>
    [...m.values()].map(x => ({ ...x, minutes: toMin(x.minutes) })).filter(x => x.minutes > 0).sort((a, b) => b.minutes - a.minutes)

  // Vaqt chizig'i: ish kunining 30 daqiqalik bo'laklari
  const start = parseHHMM(s.workStart) ?? 480
  const end = parseHHMM(s.workEnd) ?? 1080
  const slots: Slot[] = []
  for (let m = start; m < end; m += SLOT_MIN) {
    const inSlot = list.filter(r => {
      const mm = uzLocal(r.t).minuteOfDay
      return mm >= m && mm < m + SLOT_MIN
    })
    const act = toMin(inSlot.reduce((x, r) => x + r.activeSec, 0))
    const present = inSlot.length
    // Tushlik bo'lagida yozuv bo'lmasligi tabiiy — "off" deb ko'rsatiladi
    const state: SlotState = present === 0 ? 'off' : act >= Math.max(3, present * 0.3) ? 'active' : 'idle'
    slots.push({ start: hhmm(m), state, activeMin: act, presentMin: present })
  }

  const presentMin = list.length
  const activeMin = toMin(activeSec)
  return {
    firstSeen: list.length ? list[0].t.toISOString() : null,
    lastSeen: list.length ? list[list.length - 1].t.toISOString() : null,
    presentMin,
    activeMin,
    idleMin: Math.max(0, presentMin - activeMin),
    workMin: toMin(cat.work),
    distractionMin: toMin(cat.distraction),
    neutralMin: toMin(cat.neutral),
    activePct: presentMin > 0 ? Math.round((activeMin / presentMin) * 100) : null,
    apps: finalize(apps),
    sites: finalize(sites),
    timeline: slots,
  }
}

/** Kech kelish: birinchi yozuv ish boshlanishidan N daqiqa keyin bo'lsa (ish kuni bo'lsa). */
export function lateMinutes(firstSeen: string | null, s: WorkSchedule, graceMin = 10): number | null {
  if (!firstSeen) return null
  const t = new Date(firstSeen)
  const { day, minuteOfDay } = uzLocal(t)
  if (!s.workDays.includes(day)) return null
  const start = parseHHMM(s.workStart)
  if (start === null) return null
  const late = minuteOfDay - start
  return late > graceMin ? late : 0
}

export { isWorkTime }
