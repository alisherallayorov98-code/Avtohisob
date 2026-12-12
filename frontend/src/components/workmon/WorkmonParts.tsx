// Xodimlar faolligi — umumiy bo'laklar (turlar, holat nuqtasi, vaqt chizig'i, daqiqa formati).
import { cn } from '../../lib/utils'

export type Live = 'active' | 'idle' | 'offline' | null
export type Category = 'work' | 'distraction' | 'neutral'
export interface Slot { start: string; state: 'active' | 'idle' | 'off'; activeMin: number; presentMin: number }
export interface UsageItem { key: string; label: string; category: Category; minutes: number }
export interface DaySummary {
  firstSeen: string | null
  lastSeen: string | null
  presentMin: number
  activeMin: number
  idleMin: number
  workMin: number
  distractionMin: number
  neutralMin: number
  activePct: number | null
  apps: UsageItem[]
  sites: UsageItem[]
  timeline: Slot[]
}
export interface Schedule {
  workStart: string; workEnd: string; lunchStart: string | null; lunchEnd: string | null
  workDays: number[]; idleSec: number; trackTitles: boolean; retentionDays: number
}
export interface Person {
  deviceId: string
  employeeName: string
  deviceStatus: string
  live: Live
  lateMin: number | null
  summary: DaySummary
  topApps: Array<{ label: string; category: Category; minutes: number }>
}
export interface Device {
  id: string; employeeName: string; note: string | null
  status: 'pending' | 'active' | 'stopped' | 'revoked'
  code: string | null; codeExpiresAt: string | null
  hostname: string | null; windowsUser: string | null; agentVersion: string | null
  consentAt: string | null; stoppedAt: string | null; lastSeenAt: string | null; createdAt: string
}

export const errText = (e: any) => e?.response?.data?.error || e?.response?.data?.message || 'Xatolik'

/** 135 → "2 soat 15 daq" */
export function mins(m: number | null | undefined): string {
  if (m === null || m === undefined) return '—'
  if (m < 60) return `${m} daq`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} soat ${r} daq` : `${h} soat`
}

const LIVE: Record<string, { dot: string; label: string }> = {
  active: { dot: 'bg-green-500', label: 'Ishlayapti' },
  idle: { dot: 'bg-amber-400', label: "Bo'sh turibdi" },
  offline: { dot: 'bg-gray-300 dark:bg-gray-600', label: "O'chiq" },
}

export function LiveDot({ live, withLabel }: { live: Live; withLabel?: boolean }) {
  if (!live) return null
  const s = LIVE[live]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-500" title={s.label}>
      <span className={cn('w-2.5 h-2.5 rounded-full shrink-0', s.dot, live === 'active' && 'animate-pulse')} />
      {withLabel && s.label}
    </span>
  )
}

export const CAT_COLOR: Record<Category, string> = {
  work: 'text-green-700 dark:text-green-400',
  distraction: 'text-red-600 dark:text-red-400',
  neutral: 'text-gray-600 dark:text-gray-300',
}
export const CAT_BAR: Record<Category, string> = {
  work: 'bg-green-500',
  distraction: 'bg-red-400',
  neutral: 'bg-gray-300 dark:bg-gray-500',
}
export const CAT_LABEL: Record<Category, string> = { work: 'Ish', distraction: 'Chalg\'ituvchi', neutral: 'Boshqa' }

const SLOT_COLOR = { active: 'bg-green-500', idle: 'bg-amber-300', off: 'bg-gray-100 dark:bg-gray-700' }

/** Ish kunining 30 daqiqalik bo'laklari: yashil — ishladi, sariq — yoqiq lekin bo'sh, kulrang — yo'q. */
export function Timeline({ slots, tall }: { slots: Slot[]; tall?: boolean }) {
  if (!slots.length) return null
  return (
    <div>
      <div className={cn('flex gap-px rounded overflow-hidden', tall ? 'h-6' : 'h-2.5')}>
        {slots.map(s => (
          <div
            key={s.start}
            className={cn('flex-1', SLOT_COLOR[s.state])}
            title={`${s.start} — ${s.state === 'off' ? "kompyuter o'chiq" : `faol ${s.activeMin} daq / yoqiq ${s.presentMin} daq`}`}
          />
        ))}
      </div>
      {tall && (
        <div className="flex justify-between text-[10px] text-gray-400 mt-1">
          <span>{slots[0].start}</span>
          <span>{slots[Math.floor(slots.length / 2)].start}</span>
          <span>{slots[slots.length - 1].start}</span>
        </div>
      )}
    </div>
  )
}

export function TimelineLegend() {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-gray-500">
      <span className="inline-flex items-center gap-1"><span className="w-3 h-2 rounded-sm bg-green-500" />Ishladi</span>
      <span className="inline-flex items-center gap-1"><span className="w-3 h-2 rounded-sm bg-amber-300" />Yoqiq, lekin bo'sh</span>
      <span className="inline-flex items-center gap-1"><span className="w-3 h-2 rounded-sm bg-gray-200 dark:bg-gray-700" />Kompyuter o'chiq</span>
    </div>
  )
}

/** Dastur/sayt ro'yxati — ulush chizig'i bilan. */
export function UsageList({ items, empty }: { items: UsageItem[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-gray-400 py-2">{empty}</p>
  const max = Math.max(...items.map(i => i.minutes), 1)
  return (
    <ul className="space-y-2">
      {items.slice(0, 15).map(i => (
        <li key={i.key}>
          <div className="flex justify-between gap-2 text-sm">
            <span className={cn('truncate', CAT_COLOR[i.category])}>{i.label}</span>
            <span className="text-gray-500 tabular-nums shrink-0">{mins(i.minutes)}</span>
          </div>
          <div className="h-1.5 rounded bg-gray-100 dark:bg-gray-700 mt-1">
            <div className={cn('h-1.5 rounded', CAT_BAR[i.category])} style={{ width: `${Math.max(3, (i.minutes / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Bugun (UZT) — YYYY-MM-DD */
export function todayUz(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10)
}
export function shiftDay(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}
/** YYYY-MM-DD → 12.12.2026 */
export function dmy(date: string): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`
}
const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba']
export function weekday(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]
}
