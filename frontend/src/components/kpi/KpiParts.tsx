// AutoHisob KPI — umumiy turlar va ko'rinish bo'laklari.
import { useState } from 'react'
import { ChevronDown, Truck } from 'lucide-react'
import { cn } from '../../lib/utils'

export type KpiRole = 'mechanic' | 'driver'

export interface KpiItem {
  metric: string
  label: string
  unit: string
  weight: number
  target: number
  direction: 'higher' | 'lower'
  value: number | null
  achievement: number | null
  points: number | null
  excluded: boolean
}

export interface KpiRow {
  role: KpiRole
  subjectId: string
  name: string
  branchIds: string[]
  vehicles: string[]
  score: number | null
  missingCount: number
  items: KpiItem[]
}

export interface KpiResults {
  month: string
  status: 'open' | 'closed'
  closedAt: string | null
  rows: KpiRow[]
}

export interface KpiIndicator {
  id: string
  role: KpiRole
  metric: string
  label: string
  unit: string
  hint: string
  direction: 'higher' | 'lower'
  target: number
  weight: number
  isActive: boolean
}

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']

export function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  return `${MONTHS[mo - 1] ?? ''} ${y}`
}

/** Joriy oy (UZT) "YYYY-MM" */
export function currentMonthUz(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 7)
}

export function fmtValue(v: number | null, unit: string): string {
  if (v === null) return "ma'lumot yo'q"
  return unit === '%' ? `${v}%` : `${v} ${unit}`
}

function scoreTone(s: number | null) {
  if (s === null) return { text: 'text-gray-400', bar: 'bg-gray-300' }
  if (s >= 80) return { text: 'text-emerald-600 dark:text-emerald-400', bar: 'bg-emerald-500' }
  if (s >= 50) return { text: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500' }
  return { text: 'text-red-600 dark:text-red-400', bar: 'bg-red-500' }
}

export function ScoreValue({ score, className }: { score: number | null; className?: string }) {
  const tone = scoreTone(score)
  return (
    <span className={cn('font-bold tabular-nums', tone.text, className)}>
      {score === null ? '—' : score}
    </span>
  )
}

function Bar({ value }: { value: number | null }) {
  const tone = scoreTone(value)
  return (
    <div className="h-1.5 w-full rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
      <div className={cn('h-full rounded-full', tone.bar)} style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }} />
    </div>
  )
}

/** Ko'rsatkichlar jadvali: nima uchun ball shunday — xodimga tushunarli bo'lishi kerak. */
export function ItemsTable({ items }: { items: KpiItem[] }) {
  const shown = items.filter(i => i.weight > 0)
  if (shown.length === 0) return <p className="text-sm text-gray-500">Faol ko'rsatkich yo'q.</p>
  return (
    <div className="divide-y divide-gray-100 dark:divide-gray-700">
      {shown.map(i => (
        <div key={i.metric} className="py-2.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 items-center">
          <div className="min-w-0">
            <p className="text-sm text-gray-800 dark:text-gray-200">{i.label}</p>
            <p className="text-xs text-gray-500">
              {fmtValue(i.value, i.unit)}
              <span className="mx-1.5 text-gray-300">·</span>
              maqsad {i.direction === 'lower' ? "ko'pi bilan" : 'kamida'} {fmtValue(i.target, i.unit)}
              <span className="mx-1.5 text-gray-300">·</span>
              vazn {i.weight}%
            </p>
          </div>
          <div className="text-right">
            {i.achievement === null
              ? <span className="text-xs text-gray-400">hisobga olinmadi</span>
              : <span className="text-sm font-semibold tabular-nums text-gray-700 dark:text-gray-300">{i.achievement}%</span>}
          </div>
          <div className="col-span-2"><Bar value={i.achievement} /></div>
        </div>
      ))}
    </div>
  )
}

/** Rahbariyat ro'yxatidagi bitta qator (ochiladigan). */
export function KpiRowCard({ row }: { row: KpiRow }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="glass-card rounded-xl">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-4 p-4 text-left"
      >
        <div className="min-w-0 flex-1">
          <p className="font-medium text-gray-900 dark:text-white truncate">{row.name}</p>
          {row.vehicles.length > 0 && (
            <p className="text-xs text-gray-500 flex items-center gap-1 truncate">
              <Truck className="w-3.5 h-3.5 shrink-0" aria-hidden /> {row.vehicles.join(', ')}
            </p>
          )}
          {row.missingCount > 0 && (
            <p className="text-xs text-gray-400">{row.missingCount} ta ko'rsatkich bo'yicha ma'lumot yo'q (hisobga olinmadi)</p>
          )}
        </div>
        <div className="w-28 hidden sm:block"><Bar value={row.score} /></div>
        <ScoreValue score={row.score} className="text-xl w-12 text-right" />
        <ChevronDown className={cn('w-4 h-4 text-gray-400 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="px-4 pb-3 border-t border-gray-100 dark:border-gray-700">
          <ItemsTable items={row.items} />
        </div>
      )}
    </div>
  )
}
