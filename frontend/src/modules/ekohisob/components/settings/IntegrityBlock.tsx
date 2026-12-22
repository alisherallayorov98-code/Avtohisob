import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import ekoApi from '../../lib/ekoApi'
import { ekoKeys } from '../../lib/queries'
import { errMsg } from '../../lib/ekoErrors'
import {
  Badge, Banner, Button, Card, CardBody, CardHeader, DataTable, ErrorState, SkeletonList, f,
} from '../../ui'
import type { Column } from '../../ui'
import EntityCardHost from './EntityCardHost'
import type { IntegrityFindingDto, IntegrityPayload, IntegrityRunDto } from './systemTypes'

const PAGE_SIZE = 20
const dash = <span className="text-eko-muted">—</span>

/** Kvitansiya raqami teshigida `expected/actual` — summa emas, raqamlar soni: so'mda ko'rsatilmaydi. */
const hasAmounts = (r: IntegrityFindingDto) => r.check !== 'receipt_number_gap'

function Summary({ run }: { run: IntegrityRunDto }) {
  if (run.status === 'error') {
    return (
      <Banner tone="danger">
        Tekshiruv xato bilan tugadi{run.error ? `: ${run.error}` : ''}. «Hozir tekshirish» tugmasi bilan qayta urinib ko'ring.
      </Banner>
    )
  }
  if (run.total === 0) return <Banner tone="success">Farq topilmadi — pul ma'lumotlari o'zaro mos.</Banner>
  if (run.money > 0) {
    return (
      <Banner tone="danger">
        Pulga ta'sir qiluvchi {run.money} ta farq topildi{run.data > 0 ? ` (+ ${run.data} ta ma'lumot farqi)` : ''}.
        Hech narsa avtomatik tuzatilmaydi: tashkilotni ochib, hisob va to'lovlarni tekshiring.
      </Banner>
    )
  }
  return <Banner tone="warn">{run.data} ta ma'lumot farqi topildi — pul hisobiga ta'sir qilmaydi.</Banner>
}

/**
 * Pul yaxlitligi tekshiruvi: oxirgi natija + "Hozir tekshirish" + topilmalar jadvali.
 * Tashkilot nomi bosilsa kartochka (faqat ko'rish) ochiladi. Tekshiruv faqat o'qiydi.
 */
export default function IntegrityBlock({ onRan }: { onRan: () => void }) {
  const qc = useQueryClient()
  const key = [...ekoKeys.system, 'integrity']
  const [page, setPage] = useState(1)
  const [cardId, setCardId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const q = useQuery<IntegrityPayload>({
    queryKey: key,
    queryFn: async () => (await ekoApi.get('/system/integrity')).data.data,
    staleTime: 10_000,
  })

  const runM = useMutation({
    // Katta korxonada tekshiruv bir necha soniya ketadi — umumiy 30 s dan uzunroq kutamiz
    mutationFn: async () => (await ekoApi.post('/system/integrity/run', null, { timeout: 120_000 })).data.data as IntegrityPayload,
    onSuccess: data => {
      qc.setQueryData(key, data)
      setPage(1)
      onRan()
      if (data.run?.status === 'error') toast.error('Tekshiruv xato bilan tugadi')
      else toast.success(data.run && data.run.total > 0 ? `${data.run.total} ta farq topildi` : 'Farq topilmadi')
    },
    onError: e => {
      toast.error(errMsg(e))
      // Javob kelmay qolgan bo'lsa ham server natijani saqlagan bo'lishi mumkin
      qc.invalidateQueries({ queryKey: key })
    },
  })

  const blockedUntil = q.data?.nextRunAt ? Date.parse(q.data.nextRunAt) : 0
  const blocked = blockedUntil > now
  useEffect(() => {
    if (!blocked) return
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [blocked])

  const run = q.data?.run ?? null
  const findings = q.data?.findings ?? []
  const rows = findings.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const columns: Column<IntegrityFindingDto>[] = [
    { key: 'label', title: 'Tur', mobile: 'primary', render: r => <span className="font-medium">{r.label}</span> },
    {
      key: 'entity', title: 'Tashkilot',
      render: r => r.entityId
        ? (
          <Button variant="ghost" onClick={() => setCardId(r.entityId)}>
            {r.entityName ?? 'Tashkilot (topilmadi)'}
          </Button>
        )
        : dash,
    },
    { key: 'month', title: 'Oy', render: r => (r.month ? f.monthLabel(r.month) : dash) },
    {
      key: 'expected', title: 'Kutilgan', align: 'right',
      render: r => (hasAmounts(r) && r.expected !== null ? f.money(r.expected) : dash),
    },
    {
      key: 'actual', title: 'Haqiqiy', align: 'right',
      render: r => (hasAmounts(r) && r.actual !== null ? f.money(r.actual) : dash),
    },
    { key: 'detail', title: 'Izoh', render: r => <span className="eko-text-sm text-eko-text-2">{r.detail}</span> },
  ]

  return (
    <Card flush>
      <CardHeader
        title="Pul yaxlitligi tekshiruvi"
        hint={run ? `Oxirgi tekshiruv: ${f.dateTime(run.finishedAt)}` : 'Hali tekshirilmagan'}
        actions={(
          <Button
            variant="primary"
            icon={<ShieldCheck className="w-4 h-4" aria-hidden />}
            loading={runM.isPending}
            disabled={blocked}
            onClick={() => runM.mutate()}
          >
            Hozir tekshirish
          </Button>
        )}
      />
      <CardBody className="space-y-3">
        <p className="eko-text-sm text-eko-muted">
          Tizim har kecha 03:00 da to'lov, hisob, talon va kvitansiya yozuvlarining o'zaro mosligini tekshiradi.
          Tekshiruv faqat o'qiydi — hech narsani o'zgartirmaydi.
          {blocked && ` Qo'lda tekshiruv 10 daqiqada bir marta: keyingisi ${f.time(new Date(blockedUntil))} dan keyin.`}
        </p>

        {q.isLoading ? (
          <SkeletonList rows={3} />
        ) : q.isError || !q.data ? (
          <ErrorState compact title={errMsg(q.error)} onRetry={() => q.refetch()} />
        ) : (
          <>
            {run && <Summary run={run} />}
            {q.data.checks.some(c => c.count > 0) && (
              <div className="flex flex-wrap gap-2" aria-label="Topilmalar turlari bo'yicha">
                {q.data.checks.filter(c => c.count > 0).map(c => (
                  <Badge key={c.check} tone={c.severity === 'money' ? 'danger' : 'warn'}>{c.label}: {c.count}</Badge>
                ))}
              </div>
            )}
            {q.data.truncated && run && (
              <Banner tone="info">
                Jami {run.total} ta topilma; jadvalda birinchi {findings.length} tasi (pulga ta'sir qiluvchilari oldin).
                Qolganlari birinchilarini tuzatgach ko'rinadi.
              </Banner>
            )}
          </>
        )}
      </CardBody>

      {q.data && (
        <DataTable
          aria-label="Tekshiruv topilmalari"
          columns={columns}
          rows={rows}
          rowKey={(r, i) => `${r.check}:${r.ref ?? r.entityId ?? ''}:${r.month ?? ''}:${(page - 1) * PAGE_SIZE + i}`}
          empty={run
            ? { title: "Topilma yo'q", hint: 'Oxirgi tekshiruvda hech qanday farq chiqmagan.' }
            : { title: 'Hali tekshiruv bo\'lmagan', hint: "«Hozir tekshirish» tugmasini bosing yoki kechasi 03:00 ni kuting." }}
          pagination={findings.length > PAGE_SIZE
            ? { page, pageSize: PAGE_SIZE, total: findings.length, onPageChange: setPage }
            : undefined}
        />
      )}

      {cardId && <EntityCardHost entityId={cardId} onClose={() => setCardId(null)} />}
    </Card>
  )
}
