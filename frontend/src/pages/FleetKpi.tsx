// AutoHisob KPI — mexanik va haydovchi ballari. 1-bosqich: faqat ball (bonus keyin).
// Rahbariyat: ro'yxat (alifbo tartibida — ochiq reyting yo'q) + admin sozlash/oy yopish.
// Xodim: faqat o'z balli va nima uchun shunday ekani.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Wrench, Truck, Settings2, Lock, Unlock, Star } from 'lucide-react'
import api from '../lib/api'
import { cn, formatDate } from '../lib/utils'
import { useAuthStore } from '../stores/authStore'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import {
  KpiRowCard, ItemsTable, ScoreValue, monthLabel, currentMonthUz,
  type KpiResults, type KpiRow, type KpiRole,
} from '../components/kpi/KpiParts'
import KpiSettings from '../components/kpi/KpiSettings'

const errText = (e: any) => e?.response?.data?.error || e?.response?.data?.message || 'Xatolik'
const LEAD_ROLES = ['super_admin', 'admin', 'manager', 'branch_manager']
const ADMIN_ROLES = ['super_admin', 'admin']

function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <input
      type="month"
      value={value}
      max={currentMonthUz()}
      onChange={e => e.target.value && onChange(e.target.value)}
      className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800"
      aria-label="Oy"
    />
  )
}

function Header({ month, setMonth, subtitle, children }: {
  month: string; setMonth: (m: string) => void; subtitle: string; children?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">KPI</h1>
        <p className="text-sm text-gray-500">{subtitle}</p>
      </div>
      <div className="flex items-center gap-2">
        {children}
        <MonthPicker value={month} onChange={setMonth} />
      </div>
    </div>
  )
}

// ─── Xodim: o'z balli ────────────────────────────────────────────────────────

function MyKpi() {
  const [month, setMonth] = useState(currentMonthUz())
  const { data, isLoading } = useQuery<{ month: string; status: string; result: KpiRow | null }>({
    queryKey: ['fleet-kpi-my', month],
    queryFn: () => api.get('/fleet-kpi/my', { params: { month } }).then(r => r.data.data),
  })
  return (
    <div className="space-y-4 max-w-2xl">
      <Header month={month} setMonth={setMonth} subtitle={`Mening ballim · ${monthLabel(month)}`} />
      {isLoading ? <p className="text-sm text-gray-500">Yuklanmoqda...</p> : !data?.result ? (
        <EmptyState
          icon={Star}
          title="Bu oy uchun ball yo'q"
          description="Ball ta'mirlarni tizimga kiritganingizdan so'ng hisoblanadi."
        />
      ) : (
        <div className="glass-card rounded-xl p-5 space-y-4">
          <div className="flex items-baseline gap-3">
            <ScoreValue score={data.result.score} className="text-4xl" />
            <span className="text-gray-500">/ 100</span>
            {data.status === 'closed' && <span className="text-xs text-gray-500 ml-auto inline-flex items-center gap-1"><Lock className="w-3.5 h-3.5" /> Yakuniy</span>}
          </div>
          <ItemsTable items={data.result.items} />
          <p className="text-xs text-gray-500">
            Ball ta'mirlarni o'z vaqtida va rasm bilan kiritish, eski qismlarni topshirish hamda
            rad etilmagan yozuvlardan hisoblanadi. Ma'lumoti yo'q ko'rsatkich ballga ta'sir qilmaydi.
          </p>
        </div>
      )}
    </div>
  )
}

// ─── Rahbariyat ──────────────────────────────────────────────────────────────

type Tab = KpiRole | 'settings'

function LeadKpi({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient()
  const [month, setMonth] = useState(currentMonthUz())
  const [tab, setTab] = useState<Tab>('mechanic')

  const { data, isLoading } = useQuery<KpiResults>({
    queryKey: ['fleet-kpi-results', month],
    queryFn: () => api.get('/fleet-kpi/results', { params: { month } }).then(r => r.data.data),
    enabled: tab !== 'settings',
  })

  const refresh = () => qc.invalidateQueries({ queryKey: ['fleet-kpi-results'] })
  const close = useMutation({
    mutationFn: () => api.post(`/fleet-kpi/periods/${month}/close`),
    onSuccess: () => { toast.success(`${monthLabel(month)} yopildi — ballar qotirildi`); refresh() },
    onError: (e) => toast.error(errText(e)),
  })
  const reopen = useMutation({
    mutationFn: (reason: string) => api.post(`/fleet-kpi/periods/${month}/reopen`, { reason }),
    onSuccess: () => { toast.success('Oy qayta ochildi'); refresh() },
    onError: (e) => toast.error(errText(e)),
  })

  const isPast = month < currentMonthUz()
  const rows = (data?.rows ?? []).filter(r => r.role === tab)
  const counts = {
    mechanic: data?.rows.filter(r => r.role === 'mechanic').length ?? 0,
    driver: data?.rows.filter(r => r.role === 'driver').length ?? 0,
  }

  const tabs: Array<{ id: Tab; label: string; icon: typeof Wrench }> = [
    { id: 'mechanic', label: `Mexaniklar${data ? ` (${counts.mechanic})` : ''}`, icon: Wrench },
    { id: 'driver', label: `Haydovchilar${data ? ` (${counts.driver})` : ''}`, icon: Truck },
    ...(isAdmin ? [{ id: 'settings' as Tab, label: 'Sozlash', icon: Settings2 }] : []),
  ]

  return (
    <div className="space-y-4">
      <Header
        month={month}
        setMonth={setMonth}
        subtitle={`${monthLabel(month)} · ${data?.status === 'closed' ? `yopilgan${data.closedAt ? ` ${formatDate(data.closedAt)}` : ''}` : 'jonli hisob'}`}
      >
        {isAdmin && tab !== 'settings' && data && (
          data.status === 'closed' ? (
            <Button size="sm" variant="outline" icon={<Unlock className="w-4 h-4" />} loading={reopen.isPending}
              onClick={() => {
                const reason = window.prompt('Qayta ochish sababi (kamida 10 belgi):')
                if (reason) reopen.mutate(reason)
              }}>
              Qayta ochish
            </Button>
          ) : isPast ? (
            <Button size="sm" variant="outline" icon={<Lock className="w-4 h-4" />} loading={close.isPending}
              onClick={() => {
                if (window.confirm(`${monthLabel(month)} yopilsinmi? Ballar qotiriladi va keyin o'zgarmaydi.`)) close.mutate()
              }}>
              Oyni yopish
            </Button>
          ) : null
        )}
      </Header>

      <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700" role="tablist">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-2 text-sm -mb-px border-b-2 transition-colors',
              tab === t.id
                ? 'border-blue-600 text-blue-600 font-medium'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200',
            )}
          >
            <t.icon className="w-4 h-4" aria-hidden /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'settings' ? <KpiSettings /> : isLoading ? (
        <p className="text-sm text-gray-500">Hisoblanmoqda...</p>
      ) : rows.length === 0 ? (
        tab === 'mechanic' ? (
          <EmptyState
            icon={Wrench}
            title="Bu oyda mexanik topilmadi"
            description="Ta'mir kiritgan xodimlar avtomatik shu ro'yxatga tushadi (oxirgi 3 oy ichida ta'mir kiritganlar)."
          />
        ) : (
          <EmptyState
            icon={Truck}
            title="Haydovchilar ulanmagan"
            description="Haydovchi balli Telegram parvarish botidan hisoblanadi. Haydovchini mashinaga ulash uchun «Texnik parvarish» sahifasida havola yarating."
            action={
              <Link to="/vehicle-care" className="inline-flex items-center px-3 py-1.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                Texnik parvarish
              </Link>
            }
          />
        )
      ) : (
        <div className="space-y-2">
          {rows.map(r => <KpiRowCard key={`${r.role}:${r.subjectId}`} row={r} />)}
          <p className="text-xs text-gray-500 pt-1">
            Ro'yxat alifbo tartibida. Ball xodimga faqat o'ziga ko'rinadi
            {tab === 'driver' ? " (haydovchi — Telegram botda /ball buyrug'i bilan)" : " («KPI» bo'limida)"}.
            Hozircha ball pulga ta'sir qilmaydi.
          </p>
        </div>
      )}
    </div>
  )
}

export default function FleetKpi() {
  const role = useAuthStore(s => s.user?.role) ?? ''
  if (LEAD_ROLES.includes(role)) return <LeadKpi isAdmin={ADMIN_ROLES.includes(role)} />
  return <MyKpi />
}
