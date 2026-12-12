// Filial nazorati — rahbarning shaxsiy kabineti.
// Bitta ekran: holat (1 qator) → nima qilish kerak (bosib o'tiladi) → xarajat → jamoa KPI → hisobot.
// Filial rahbari/menejer — o'z filiali; admin — barcha filiallar + filiallar jadvali.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, ArrowLeft } from 'lucide-react'
import api from '../lib/api'
import { formatDateTime } from '../lib/utils'
import { useAuthStore } from '../stores/authStore'
import ExcelExportButton from '../components/ui/ExcelExportButton'
import {
  VerdictBanner, AttentionList, CostCard, KpiCard, BranchTable, type ControlData,
} from '../components/control/ControlParts'

const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr']
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

function monthOptions(): string[] {
  const now = new Date(Date.now() + 5 * 3600 * 1000)
  return [0, 1, 2].map(i => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    return d.toISOString().slice(0, 7)
  })
}

function Skeleton() {
  return (
    <div className="space-y-3 animate-pulse" aria-hidden>
      <div className="h-20 rounded-xl bg-gray-100 dark:bg-gray-800" />
      <div className="h-28 rounded-xl bg-gray-100 dark:bg-gray-800" />
      <div className="grid md:grid-cols-2 gap-3">
        <div className="h-48 rounded-xl bg-gray-100 dark:bg-gray-800" />
        <div className="h-48 rounded-xl bg-gray-100 dark:bg-gray-800" />
      </div>
    </div>
  )
}

export default function BranchControl() {
  const fullName = useAuthStore(s => s.user?.fullName) ?? ''
  const months = monthOptions()
  const [month, setMonth] = useState(months[0])
  const [branchId, setBranchId] = useState('')

  const { data, isLoading, isFetching, error, refetch } = useQuery<ControlData>({
    queryKey: ['branch-control', month, branchId],
    queryFn: () => api.get('/branch-control', { params: { month, branchId: branchId || undefined } }).then(r => r.data.data),
    refetchInterval: 5 * 60 * 1000,
  })

  const firstName = fullName.split(' ')[0]
  const scopeName = data
    ? data.branches.length === 1 ? data.branches[0].name : `Barcha filiallar (${data.branches.length})`
    : ''

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-gray-500">{firstName ? `Assalomu alaykum, ${firstName}` : 'Assalomu alaykum'}</p>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white truncate">
            {branchId && (
              <button type="button" onClick={() => setBranchId('')} className="mr-2 align-middle text-gray-400 hover:text-gray-700" aria-label="Barcha filiallarga qaytish">
                <ArrowLeft className="w-5 h-5 inline" />
              </button>
            )}
            {scopeName || 'Filial nazorati'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={month}
            onChange={e => setMonth(e.target.value)}
            className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800"
            aria-label="Davr"
          >
            {months.map((m, i) => <option key={m} value={m}>{i === 0 ? `Shu oy (${monthLabel(m)})` : monthLabel(m)}</option>)}
          </select>
          <ExcelExportButton
            endpoint="/branch-control/report.xlsx"
            params={{ month, branchId: branchId || undefined }}
            filename={`nazorat_${month}.xlsx`}
            label="Hisobot"
            size="sm"
          />
          <button
            type="button"
            onClick={() => refetch()}
            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
            aria-label="Yangilash"
          >
            <RefreshCw className={isFetching ? 'w-4 h-4 animate-spin' : 'w-4 h-4'} />
          </button>
        </div>
      </div>

      {isLoading ? <Skeleton /> : error || !data ? (
        <div className="glass-card rounded-xl p-6 text-center space-y-2">
          <p className="text-gray-700 dark:text-gray-300">Ma'lumotni yuklab bo'lmadi.</p>
          <button type="button" onClick={() => refetch()} className="text-sm text-blue-600 hover:underline">Qayta urinish</button>
        </div>
      ) : (
        <>
          <VerdictBanner verdict={data.verdict} vehicleCount={data.vehicleCount} />
          <AttentionList items={data.attention} />
          <div className="grid md:grid-cols-2 gap-3">
            <CostCard costs={data.costs} partial={data.partial} />
            <KpiCard kpi={data.kpi} />
          </div>
          {!branchId && <BranchTable rows={data.byBranch} onPick={setBranchId} />}
          <p className="text-xs text-gray-400">
            Yangilangan: {formatDateTime(data.generatedAt)} · har 5 daqiqada o'zi yangilanadi.
            {' '}Masalalar ro'yxati har doim hozirgi holatni ko'rsatadi; xarajat va KPI — tanlangan oy uchun.
          </p>
        </>
      )}
    </div>
  )
}
