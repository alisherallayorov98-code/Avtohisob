// Filial nazorati — ko'rinish bo'laklari. Sodda: rahbar 5 soniyada "nima qilishim kerak"ni ko'radi.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2, AlertTriangle, AlertOctagon, ChevronRight, Wrench, Fuel, Receipt,
  TrendingUp, TrendingDown, Users, Truck,
} from 'lucide-react'
import { cn } from '../../lib/utils'

export type Severity = 'critical' | 'warning' | 'info'

export interface AttentionItem {
  kind: string
  severity: Severity
  label: string
  count: number
  path: string
  details: Array<{ title: string; note?: string; path?: string }>
}

export interface KpiTeam { count: number; scored: number; avg: number | null; low: number }

export interface ControlData {
  generatedAt: string
  month: string
  partial: boolean
  isAdmin: boolean
  branches: Array<{ id: string; name: string }>
  vehicleCount: number
  verdict: { tone: 'ok' | 'warning' | 'critical'; text: string }
  attention: AttentionItem[]
  costs: { repair: number; fuel: number; other: number; total: number; prevTotal: number; changePct: number | null }
  kpi: { mechanic: KpiTeam; driver: KpiTeam; status: 'open' | 'closed' }
  byBranch: Array<{
    branchId: string; name: string; vehicles: number; critical: number; warning: number
    cost: number; mechanicAvg: number | null; driverAvg: number | null
  }>
}

/** Rahbarga qulay summa: 12 400 000 → "12,4 mln so'm" */
export function fmtSom(n: number): string {
  const a = Math.abs(n)
  if (a >= 1e9) return `${(n / 1e9).toFixed(1).replace('.', ',')} mlrd so'm`
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} mln so'm`
  return `${Math.round(n).toLocaleString('ru-RU')} so'm`
}

const SEV = {
  critical: { dot: 'bg-red-500', text: 'text-red-700 dark:text-red-400' },
  warning: { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' },
  info: { dot: 'bg-blue-400', text: 'text-gray-700 dark:text-gray-300' },
}

export function VerdictBanner({ verdict, vehicleCount }: { verdict: ControlData['verdict']; vehicleCount: number }) {
  const cfg = {
    ok: { icon: CheckCircle2, box: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800', ic: 'text-emerald-600', sub: "Shoshilinch ish yo'q. Quyidagi ma'lumotlar — kuzatish uchun." },
    warning: { icon: AlertTriangle, box: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800', ic: 'text-amber-600', sub: 'Pastdagi ro\'yxatni ko\'rib chiqing — har birini bosib, joyiga o\'tasiz.' },
    critical: { icon: AlertOctagon, box: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800', ic: 'text-red-600', sub: "Qizil belgili masalalarni bugun hal qiling." },
  }[verdict.tone]
  const Icon = cfg.icon
  return (
    <div className={cn('rounded-xl border p-4 flex items-center gap-4', cfg.box)}>
      <Icon className={cn('w-9 h-9 shrink-0', cfg.ic)} aria-hidden />
      <div className="min-w-0">
        <p className="text-lg font-semibold text-gray-900 dark:text-white">{verdict.text}</p>
        <p className="text-sm text-gray-600 dark:text-gray-400">{cfg.sub} · {vehicleCount} ta mashina</p>
      </div>
    </div>
  )
}

function AttentionCard({ item }: { item: AttentionItem }) {
  const sev = SEV[item.severity]
  const more = item.count - item.details.length
  return (
    <div className="glass-card rounded-xl overflow-hidden">
      <Link to={item.path} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
        <span className={cn('w-2.5 h-2.5 rounded-full shrink-0', sev.dot)} aria-hidden />
        <span className={cn('flex-1 font-medium', sev.text)}>{item.label}</span>
        <span className="text-sm text-gray-500 inline-flex items-center gap-0.5">Ko'rish <ChevronRight className="w-4 h-4" aria-hidden /></span>
      </Link>
      {item.details.length > 0 && (
        <ul className="border-t border-gray-100 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
          {item.details.map((d, i) => (
            <li key={i}>
              <Link to={d.path || item.path} className="flex items-baseline gap-3 px-4 py-2 pl-9 hover:bg-gray-50 dark:hover:bg-gray-800/50 text-sm">
                <span className="font-medium text-gray-900 dark:text-white shrink-0">{d.title}</span>
                {d.note && <span className="text-gray-500 truncate">{d.note}</span>}
              </Link>
            </li>
          ))}
          {more > 0 && (
            <li>
              <Link to={item.path} className="block px-4 py-2 pl-9 text-sm text-blue-600 hover:underline">yana {more} ta →</Link>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) return null
  return (
    <section className="space-y-2" aria-label="Diqqat talab qiladi">
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Diqqat talab qiladi</h2>
      {items.map(i => <AttentionCard key={i.kind} item={i} />)}
    </section>
  )
}

export function CostCard({ costs, partial }: { costs: ControlData['costs']; partial: boolean }) {
  const up = (costs.changePct ?? 0) > 0
  const lines = [
    { icon: Wrench, label: "Ta'mir", value: costs.repair },
    { icon: Fuel, label: "Yoqilg'i", value: costs.fuel },
    { icon: Receipt, label: 'Boshqa', value: costs.other },
  ]
  return (
    <section className="glass-card rounded-xl p-4 space-y-3">
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Xarajat</h2>
      <div>
        <p className="text-3xl font-bold text-gray-900 dark:text-white tabular-nums">{fmtSom(costs.total)}</p>
        {costs.changePct !== null ? (
          <p className={cn('text-sm inline-flex items-center gap-1', up ? 'text-red-600' : 'text-emerald-600')}>
            {up ? <TrendingUp className="w-4 h-4" aria-hidden /> : <TrendingDown className="w-4 h-4" aria-hidden />}
            {up ? '+' : ''}{costs.changePct}% {partial ? "o'tgan oyning shu kunlariga nisbatan" : "o'tgan oyga nisbatan"}
          </p>
        ) : (
          <p className="text-sm text-gray-500">O'tgan davr bilan solishtirish uchun ma'lumot yo'q</p>
        )}
      </div>
      <ul className="space-y-1.5">
        {lines.map(l => (
          <li key={l.label} className="flex items-center gap-2 text-sm">
            <l.icon className="w-4 h-4 text-gray-400" aria-hidden />
            <span className="flex-1 text-gray-600 dark:text-gray-400">{l.label}</span>
            <span className="font-medium tabular-nums text-gray-900 dark:text-white">{fmtSom(l.value)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function TeamLine({ icon: Icon, label, team, empty }: { icon: typeof Users; label: string; team: KpiTeam; empty: string }) {
  const tone = team.avg === null ? 'text-gray-400' : team.avg >= 80 ? 'text-emerald-600' : team.avg >= 50 ? 'text-amber-600' : 'text-red-600'
  return (
    <div className="flex items-center gap-3">
      <Icon className="w-5 h-5 text-gray-400 shrink-0" aria-hidden />
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-900 dark:text-white">{label}</p>
        <p className="text-xs text-gray-500">
          {team.count === 0 ? empty : `${team.count} kishi${team.low > 0 ? ` · ${team.low} tasi 50 dan past` : ''}`}
        </p>
      </div>
      <span className={cn('text-2xl font-bold tabular-nums', tone)}>{team.avg ?? '—'}</span>
    </div>
  )
}

export function KpiCard({ kpi }: { kpi: ControlData['kpi'] }) {
  return (
    <section className="glass-card rounded-xl p-4 space-y-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Jamoa KPI</h2>
        <Link to="/kpi" className="text-sm text-blue-600 hover:underline">Batafsil →</Link>
      </div>
      <TeamLine icon={Wrench} label="Mexaniklar (o'rtacha ball)" team={kpi.mechanic} empty="Bu oyda ta'mir kiritilmagan" />
      <TeamLine icon={Truck} label="Haydovchilar (o'rtacha ball)" team={kpi.driver} empty="Haydovchilar botga ulanmagan" />
      <p className="text-xs text-gray-500">{kpi.status === 'closed' ? 'Oy yopilgan — yakuniy ballar.' : "Jonli hisob, oy davomida o'zgaradi."}</p>
    </section>
  )
}

export function BranchTable({ rows, onPick }: { rows: ControlData['byBranch']; onPick: (id: string) => void }) {
  const [sortCost, setSortCost] = useState(false)
  if (rows.length === 0) return null
  const list = sortCost ? [...rows].sort((a, b) => b.cost - a.cost) : rows
  return (
    <section className="glass-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">Filiallar</h2>
        <button type="button" onClick={() => setSortCost(v => !v)} className="text-xs text-blue-600 hover:underline">
          {sortCost ? 'Nomi bo\'yicha' : "Xarajat bo'yicha saralash"}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-gray-500 border-y border-gray-100 dark:border-gray-700">
            <tr>
              <th className="text-left font-medium px-4 py-2">Filial</th>
              <th className="text-right font-medium px-3 py-2">Mashina</th>
              <th className="text-right font-medium px-3 py-2">Masalalar</th>
              <th className="text-right font-medium px-3 py-2">Xarajat</th>
              <th className="text-right font-medium px-3 py-2">Mexanik</th>
              <th className="text-right font-medium px-4 py-2">Haydovchi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {list.map(r => (
              <tr key={r.branchId} onClick={() => onPick(r.branchId)} className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50">
                <td className="px-4 py-2.5 font-medium text-gray-900 dark:text-white">{r.name}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.vehicles}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {r.critical > 0 && <span className="text-red-600 font-semibold">{r.critical}</span>}
                  {r.critical > 0 && r.warning > 0 && <span className="text-gray-300"> · </span>}
                  {r.warning > 0 && <span className="text-amber-600">{r.warning}</span>}
                  {r.critical === 0 && r.warning === 0 && <CheckCircle2 className="w-4 h-4 text-emerald-500 inline" aria-label="Masala yo'q" />}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{fmtSom(r.cost)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.mechanicAvg ?? '—'}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{r.driverAvg ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2 text-xs text-gray-500 border-t border-gray-100 dark:border-gray-700">Filialni bosing — faqat o'sha filial ko'rinadi.</p>
    </section>
  )
}
