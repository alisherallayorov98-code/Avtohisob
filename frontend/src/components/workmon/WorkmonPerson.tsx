// Bitta xodimning kuni: vaqt chizig'i, dasturlar, saytlar, 7 kunlik trend.
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import api from '../../lib/api'
import { formatTime, formatDateTime, cn } from '../../lib/utils'
import {
  LiveDot, Timeline, TimelineLegend, UsageList, mins, todayUz, dmy, weekday, CAT_BAR, CAT_LABEL,
  type DaySummary, type Device, type Live, type Category,
} from './WorkmonParts'
import { DayPicker } from './WorkmonOverview'

interface PersonData {
  device: Device
  date: string
  live: Live
  lateMin: number | null
  summary: DaySummary
  trend: Array<{ date: string; activeMin: number; presentMin: number }>
  topTitles: Array<{ title: string; minutes: number }>
}

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4', className)}>
      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{title}</h3>
      {children}
    </section>
  )
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={cn('text-lg font-semibold tabular-nums', tone ?? 'text-gray-900 dark:text-white')}>{value}</p>
    </div>
  )
}

export default function WorkmonPerson({ deviceId, date, setDate, onBack }: {
  deviceId: string
  date: string
  setDate: (d: string) => void
  onBack: () => void
}) {
  const { data, isLoading, error } = useQuery<PersonData>({
    queryKey: ['workmon-person', deviceId, date],
    queryFn: () => api.get(`/workmon/people/${deviceId}`, { params: { date } }).then(r => r.data.data),
    refetchInterval: date === todayUz() ? 60 * 1000 : false,
  })

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <button type="button" onClick={onBack} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Orqaga">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold text-gray-900 dark:text-white truncate">{data?.device.employeeName ?? '…'}</h2>
        {data && <LiveDot live={data.live} withLabel />}
      </div>
      <DayPicker date={date} onChange={setDate} />
    </div>
  )

  if (isLoading) return <div className="space-y-4">{header}<div className="h-64 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" /></div>
  if (error || !data) return <div className="space-y-4">{header}<p className="text-sm text-red-600">Ma'lumotni yuklab bo'lmadi</p></div>

  const s = data.summary
  const cats = (['work', 'neutral', 'distraction'] as Category[])
    .map(c => ({ c, m: c === 'work' ? s.workMin : c === 'distraction' ? s.distractionMin : s.neutralMin }))
  const catTotal = cats.reduce((x, y) => x + y.m, 0)
  const trendMax = Math.max(...data.trend.map(t => t.presentMin), 1)

  return (
    <div className="space-y-4">
      {header}

      {s.presentMin === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-8 text-center text-sm text-gray-500">
          Bu kuni ish vaqtida kompyuter yoqilmagan (yoki dastur ishlamagan).
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 grid grid-cols-2 md:grid-cols-5 gap-4">
            <Fact label="Keldi" value={formatTime(s.firstSeen)} tone={(data.lateMin ?? 0) > 0 ? 'text-amber-600' : undefined} />
            <Fact label="Oxirgi faollik" value={formatTime(s.lastSeen)} />
            <Fact label="Kompyuter yoqiq" value={mins(s.presentMin)} />
            <Fact label="Faol ishlagan" value={mins(s.activeMin)} tone="text-green-600" />
            <Fact label="Bo'sh turgan" value={mins(s.idleMin)} tone="text-amber-600" />
            {(data.lateMin ?? 0) > 0 && (
              <p className="col-span-full text-xs text-amber-700 dark:text-amber-300">Ish boshlanishidan {mins(data.lateMin)} kech kirgan.</p>
            )}
          </div>

          <Card title="Kun davomida">
            <Timeline slots={s.timeline} tall />
            <div className="mt-3"><TimelineLegend /></div>
          </Card>

          {catTotal > 0 && (
            <Card title="Faol vaqt nimaga ketdi">
              <div className="flex h-3 rounded overflow-hidden">
                {cats.filter(x => x.m > 0).map(x => (
                  <div key={x.c} className={CAT_BAR[x.c]} style={{ width: `${(x.m / catTotal) * 100}%` }} title={`${CAT_LABEL[x.c]}: ${mins(x.m)}`} />
                ))}
              </div>
              <div className="flex flex-wrap gap-4 mt-2 text-sm">
                {cats.map(x => (
                  <span key={x.c} className="inline-flex items-center gap-1.5">
                    <span className={cn('w-2.5 h-2.5 rounded-sm', CAT_BAR[x.c])} />
                    {CAT_LABEL[x.c]}: <b className="tabular-nums">{mins(x.m)}</b>
                    <span className="text-gray-400 text-xs">({Math.round((x.m / catTotal) * 100)}%)</span>
                  </span>
                ))}
              </div>
              <p className="text-xs text-gray-400 mt-2">
                "Ish" — Excel, Word, 1C, soliq/bank saytlari va h.k.; "Chalg'ituvchi" — YouTube, ijtimoiy tarmoqlar, o'yinlar. Taxminiy ajratish.
              </p>
            </Card>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            <Card title="Dasturlar"><UsageList items={s.apps} empty="Yozuv yo'q" /></Card>
            <Card title="Saytlar (faqat sayt nomi)"><UsageList items={s.sites} empty="Brauzerda sayt ochilmagan" /></Card>
          </div>

          {data.topTitles.length > 0 && (
            <Card title="Oyna sarlavhalari">
              <ul className="space-y-1 text-sm">
                {data.topTitles.map(t => (
                  <li key={t.title} className="flex justify-between gap-3">
                    <span className="truncate text-gray-700 dark:text-gray-200">{t.title}</span>
                    <span className="text-gray-500 tabular-nums shrink-0">{mins(t.minutes)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <Card title="Oxirgi 7 kun">
        <div className="flex items-end gap-2 h-32">
          {data.trend.map(t => (
            <div key={t.date} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <span className="text-[10px] text-gray-500 tabular-nums">{t.activeMin ? mins(t.activeMin).replace(' daq', 'd').replace(' soat', 's') : ''}</span>
              <div className="w-full flex-1 flex items-end">
                <div className="w-full rounded-t bg-amber-200 dark:bg-amber-900/40 relative" style={{ height: `${(t.presentMin / trendMax) * 100}%` }} title={`Yoqiq ${mins(t.presentMin)}, faol ${mins(t.activeMin)}`}>
                  <div className="absolute bottom-0 inset-x-0 rounded-t bg-green-500" style={{ height: t.presentMin ? `${Math.min(100, (t.activeMin / t.presentMin) * 100)}%` : 0 }} />
                </div>
              </div>
              <button type="button" onClick={() => setDate(t.date)} className={cn('text-[10px] truncate', t.date === date ? 'font-bold text-blue-600' : 'text-gray-500 hover:text-blue-600')}>
                {weekday(t.date).slice(0, 3)} {dmy(t.date).slice(0, 5)}
              </button>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-400 mt-2">Yashil — faol ishlagan, sariq — yoqiq lekin bo'sh.</p>
      </Card>

      <p className="text-xs text-gray-400">
        Kompyuter: {data.device.hostname ?? '—'}{data.device.windowsUser ? ` (${data.device.windowsUser})` : ''}
        {data.device.consentAt && <> · xodim rozilik bergan: {formatDateTime(data.device.consentAt)}</>}
      </p>
    </div>
  )
}
