// AutoHisob KPI sozlamasi (faqat admin): maqsad, vazn, faollik va KPI'dan chiqarilgan xodimlar.
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { cn } from '../../lib/utils'
import Button from '../ui/Button'
import type { KpiIndicator, KpiRole } from './KpiParts'

const errText = (e: any) => e?.response?.data?.error || e?.response?.data?.message || 'Xatolik'

interface SchemeData {
  indicators: KpiIndicator[]
  excludedUserIds: string[]
  users: Array<{ id: string; fullName: string; role: string }>
}

function IndicatorRow({ ind }: { ind: KpiIndicator }) {
  const qc = useQueryClient()
  const [target, setTarget] = useState(String(ind.target))
  const [weight, setWeight] = useState(String(ind.weight))
  useEffect(() => { setTarget(String(ind.target)); setWeight(String(ind.weight)) }, [ind.target, ind.weight])
  const dirty = target !== String(ind.target) || weight !== String(ind.weight)

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put(`/fleet-kpi/indicators/${ind.id}`, body),
    onSuccess: () => {
      toast.success('Saqlandi')
      qc.invalidateQueries({ queryKey: ['fleet-kpi-scheme'] })
      qc.invalidateQueries({ queryKey: ['fleet-kpi-results'] })
    },
    onError: (e) => toast.error(errText(e)),
  })

  const input = 'w-20 px-2 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 tabular-nums'
  return (
    <div className={cn('py-3 flex flex-wrap items-center gap-3', !ind.isActive && 'opacity-60')}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium text-gray-800 dark:text-gray-200">{ind.label}</p>
        <p className="text-xs text-gray-500">{ind.hint}</p>
      </div>
      <label className="text-xs text-gray-500 flex items-center gap-1.5">
        {ind.direction === 'lower' ? "Ko'pi bilan" : 'Maqsad'}
        <input className={input} type="number" min={0} value={target} onChange={e => setTarget(e.target.value)} />
        <span className="w-6">{ind.unit}</span>
      </label>
      <label className="text-xs text-gray-500 flex items-center gap-1.5">
        Vazn
        <input className={input} type="number" min={0} max={100} value={weight} onChange={e => setWeight(e.target.value)} />
        %
      </label>
      <label className="text-xs text-gray-500 flex items-center gap-1.5 cursor-pointer">
        <input
          type="checkbox"
          checked={ind.isActive}
          onChange={e => save.mutate({ isActive: e.target.checked })}
          disabled={save.isPending}
        />
        Faol
      </label>
      <Button
        size="sm"
        variant={dirty ? 'primary' : 'outline'}
        disabled={!dirty}
        loading={save.isPending}
        onClick={() => save.mutate({ target: Number(target), weight: Number(weight) })}
      >
        Saqlash
      </Button>
    </div>
  )
}

function RoleBlock({ role, indicators }: { role: KpiRole; indicators: KpiIndicator[] }) {
  const list = indicators.filter(i => i.role === role)
  const sum = list.filter(i => i.isActive).reduce((s, i) => s + i.weight, 0)
  return (
    <section className="glass-card rounded-xl p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold text-gray-900 dark:text-white">{role === 'mechanic' ? 'Mexaniklar' : 'Haydovchilar'}</h3>
        <p className={cn('text-xs', sum === 100 ? 'text-gray-500' : 'text-amber-600')}>
          Vaznlar yig'indisi: {sum}%{sum !== 100 && " (100% bo'lishi shart emas — ball nisbatda hisoblanadi)"}
        </p>
      </div>
      <div className="divide-y divide-gray-100 dark:divide-gray-700">
        {list.map(i => <IndicatorRow key={i.id} ind={i} />)}
      </div>
    </section>
  )
}

function ExcludedUsers({ data }: { data: SchemeData }) {
  const qc = useQueryClient()
  const [sel, setSel] = useState<Set<string>>(new Set(data.excludedUserIds))
  useEffect(() => { setSel(new Set(data.excludedUserIds)) }, [data.excludedUserIds])
  const dirty = sel.size !== data.excludedUserIds.length || data.excludedUserIds.some(id => !sel.has(id))

  const save = useMutation({
    mutationFn: () => api.put('/fleet-kpi/settings', { excludedUserIds: [...sel] }),
    onSuccess: () => {
      toast.success('Saqlandi')
      qc.invalidateQueries({ queryKey: ['fleet-kpi-scheme'] })
      qc.invalidateQueries({ queryKey: ['fleet-kpi-results'] })
    },
    onError: (e) => toast.error(errText(e)),
  })

  return (
    <section className="glass-card rounded-xl p-4 space-y-3">
      <div>
        <h3 className="font-semibold text-gray-900 dark:text-white">KPI'dan chiqarilgan xodimlar</h3>
        <p className="text-xs text-gray-500">
          Ta'mir kiritgan har bir xodim avtomatik mexanik deb olinadi. Mexanik bo'lmaganlarni
          (masalan, buxgalter yoki admin) shu yerda belgilang.
        </p>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-72 overflow-y-auto">
        {data.users.map(u => (
          <label key={u.id} className="flex items-center gap-2 text-sm px-2 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer">
            <input
              type="checkbox"
              checked={sel.has(u.id)}
              onChange={e => {
                const next = new Set(sel)
                if (e.target.checked) next.add(u.id); else next.delete(u.id)
                setSel(next)
              }}
            />
            <span className="truncate">{u.fullName}</span>
          </label>
        ))}
      </div>
      <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Saqlash</Button>
    </section>
  )
}

export default function KpiSettings() {
  const { data, isLoading } = useQuery<SchemeData>({
    queryKey: ['fleet-kpi-scheme'],
    queryFn: () => api.get('/fleet-kpi/scheme').then(r => r.data.data),
  })
  if (isLoading || !data) return <p className="text-sm text-gray-500 p-4">Yuklanmoqda...</p>
  return (
    <div className="space-y-4">
      <RoleBlock role="mechanic" indicators={data.indicators} />
      <RoleBlock role="driver" indicators={data.indicators} />
      <ExcludedUsers data={data} />
    </div>
  )
}
