import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import ekoApi from '../../lib/ekoApi'
import { ekoKeys } from '../../lib/queries'
import { errMsg } from '../../lib/ekoErrors'
import { Banner, Button, Card, CardHeader, DataTable, ErrorState, SkeletonList, f } from '../../ui'
import type { Column } from '../../ui'
import IntegrityBlock from './IntegrityBlock'
import { LevelBadge, ValueCell } from './systemParts'
import type { JobDto, StatusLevel, StatusRowDto, SystemStatusData } from './systemTypes'

const dash = <span className="text-eko-muted">—</span>

const configColumns: Column<StatusRowDto>[] = [
  { key: 'label', title: 'Nima', width: '26%', render: r => <span className="font-medium">{r.label}</span> },
  { key: 'level', title: 'Holat', width: 120, render: r => <LevelBadge level={r.level} /> },
  { key: 'value', title: 'Qiymat', render: r => <ValueCell value={r.value} todo={r.todo} /> },
]

const jobColumns: Column<JobDto>[] = [
  { key: 'label', title: 'Ish', width: '26%', render: j => <span className="font-medium">{j.label}</span> },
  { key: 'level', title: 'Holat', width: 120, render: j => <LevelBadge level={j.level} idleLabel="Ishlamagan" /> },
  { key: 'last', title: 'Oxirgi ishga tushish', width: 170, render: j => (j.lastStartedAt ? f.dateTime(j.lastStartedAt) : dash) },
  { key: 'value', title: 'Natija', render: j => <ValueCell value={j.value} todo={j.todo} /> },
]

function overall(levels: StatusLevel[]) {
  const bad = levels.filter(l => l === 'bad').length
  const warn = levels.filter(l => l === 'warn').length
  return { bad, warn }
}

/**
 * Tizim holati (faqat admin): nima sozlanmagan, qaysi jarayon yetakchi, cron'lar qachon ishlagan va pul
 * yaxlitligi tekshiruvi natijasi. Kalitlarning o'zi ko'rsatilmaydi — faqat bor-yo'qligi. Daraja va
 * "nima qilish kerak" matnlari serverdan keladi.
 */
export default function SystemStatusCard() {
  const qc = useQueryClient()
  const statusKey = [...ekoKeys.system, 'status']
  const q = useQuery<SystemStatusData>({
    queryKey: statusKey,
    queryFn: async () => (await ekoApi.get('/system/status')).data.data,
    staleTime: 10_000,
    refetchInterval: 60_000,
  })

  if (q.isLoading) return <Card flush><SkeletonList rows={6} /></Card>
  if (q.isError || !q.data) return <Card flush><ErrorState title={errMsg(q.error)} onRetry={() => q.refetch()} /></Card>

  const d = q.data
  const configRows: StatusRowDto[] = [...d.config, d.leader]
  const { bad, warn } = overall([
    ...configRows.map(r => r.level),
    ...(d.jobs ?? []).map(j => j.level),
    d.integrity.level,
    ...(d.jobs === null ? ['bad' as const] : []),
  ])

  return (
    <div className="space-y-4">
      {bad > 0 ? (
        <Banner tone="danger">
          {bad} ta muammo{warn > 0 ? ` va ${warn} ta ogohlantirish` : ''} bor. Avval qizil qatorlarni tuzating.
        </Banner>
      ) : warn > 0 ? (
        <Banner tone="warn">{warn} ta ogohlantirish bor — sariq qatorlarni ko'rib chiqing.</Banner>
      ) : (
        <Banner tone="success">Hammasi joyida.</Banner>
      )}

      <Card flush>
        <CardHeader
          title="Sozlamalar va yetakchi jarayon"
          hint="Kalitlarning o'zi ko'rsatilmaydi — faqat sozlangan-sozlanmagani"
          actions={(
            <Button icon={<RefreshCw className="w-4 h-4" aria-hidden />} loading={q.isFetching} onClick={() => q.refetch()}>
              Yangilash
            </Button>
          )}
        />
        <DataTable
          aria-label="Sozlamalar holati"
          columns={configColumns}
          rows={configRows}
          rowKey={r => r.key}
        />
        {d.leader.holder && (
          <p className="px-4 sm:px-5 py-3 eko-text-xs text-eko-muted border-t border-eko-line">
            Yetakchi: {d.leader.holder}{d.leader.expiresAt ? ` · ijara ${f.dateTime(d.leader.expiresAt)} gacha` : ''}.
            Cron ishlari va Telegram botlar faqat shu jarayonda ishlaydi.
          </p>
        )}
      </Card>

      <Card flush>
        <CardHeader title="Cron ishlari" hint="Oxirgi ishga tushish va natija; ish o'z davridan uzoq ishlamasa sariq" />
        {d.jobs === null ? (
          <ErrorState
            compact
            title="Cron holatini o'qib bo'lmadi"
            hint="Migratsiya qo'llanganini tekshiring (jadval: ekohisob_job_status)."
          />
        ) : (
          <DataTable aria-label="Cron ishlari" columns={jobColumns} rows={d.jobs} rowKey={j => j.name} />
        )}
      </Card>

      <IntegrityBlock onRan={() => qc.invalidateQueries({ queryKey: statusKey })} />
    </div>
  )
}
