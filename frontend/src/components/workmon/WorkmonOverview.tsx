// "Bugun" — rahbar bir qarashda: kim ishda, kim bo'sh, kim kelmagan; har xodim bitta kartochka.
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Monitor } from 'lucide-react'
import api from '../../lib/api'
import { formatTime, cn } from '../../lib/utils'
import {
  LiveDot, Timeline, TimelineLegend, mins, todayUz, shiftDay, dmy, weekday, CAT_COLOR,
  type Person, type Schedule,
} from './WorkmonParts'

interface OverviewData {
  date: string
  isToday: boolean
  schedule: Schedule
  totals: {
    devices: number; active: number; idle: number; offline: number
    came: number; late: number; avgActiveMin: number | null; distractionMin: number
  }
  people: Person[]
}

export function DayPicker({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const today = todayUz()
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => onChange(shiftDay(date, -1))} className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700" aria-label="Oldingi kun">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <span className="px-3 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 min-w-[150px] text-center">
        {date === today ? 'Bugun' : weekday(date)}, {dmy(date)}
      </span>
      <button type="button" disabled={date >= today} onClick={() => onChange(shiftDay(date, 1))} className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40" aria-label="Keyingi kun">
        <ChevronRight className="w-4 h-4" />
      </button>
      {date !== today && (
        <button type="button" onClick={() => onChange(today)} className="ml-1 text-sm text-blue-600 hover:underline">Bugun</button>
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={cn('text-xl font-bold tabular-nums', tone ?? 'text-gray-900 dark:text-white')}>{value}</p>
    </div>
  )
}

function PersonCard({ p, isToday, onOpen }: { p: Person; isToday: boolean; onOpen: () => void }) {
  const s = p.summary
  const absent = s.presentMin === 0
  const activeShare = s.presentMin ? (s.activeMin / s.presentMin) * 100 : 0
  return (
    <button
      type="button"
      onClick={onOpen}
      className="text-left rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 hover:border-blue-400 hover:shadow-sm transition-[border-color,box-shadow] space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900 dark:text-white truncate">{p.employeeName}</p>
          <p className="text-xs text-gray-500">
            {absent
              ? (isToday ? 'Bugun hali kirmagan' : 'Bu kuni kompyuter yoqilmagan')
              : <>Keldi {formatTime(s.firstSeen)} · oxirgi {formatTime(s.lastSeen)}</>}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <LiveDot live={p.live} withLabel />
          {p.deviceStatus === 'stopped' && <span className="text-[11px] text-gray-400">kuzatuv to'xtatilgan</span>}
          {(p.lateMin ?? 0) > 0 && <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{mins(p.lateMin)} kech</span>}
        </div>
      </div>

      {!absent && (
        <>
          <div>
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>Faol <b className="text-gray-800 dark:text-gray-100">{mins(s.activeMin)}</b></span>
              <span>bo'sh {mins(s.idleMin)}</span>
            </div>
            <div className="h-2 rounded bg-amber-200 dark:bg-amber-900/40 overflow-hidden">
              <div className="h-2 bg-green-500" style={{ width: `${activeShare}%` }} />
            </div>
          </div>
          <Timeline slots={s.timeline} />
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-gray-500">
              {p.topApps.length
                ? p.topApps.map((a, i) => (
                    <span key={a.label}>{i > 0 && ' · '}<span className={CAT_COLOR[a.category]}>{a.label}</span></span>
                  ))
                : '—'}
            </span>
            {s.distractionMin > 0 && (
              <span className="shrink-0 text-red-600 dark:text-red-400" title="YouTube, ijtimoiy tarmoqlar, o'yinlar va h.k.">
                chalg'ish {mins(s.distractionMin)}
              </span>
            )}
          </div>
        </>
      )}
    </button>
  )
}

export default function WorkmonOverview({ date, setDate, onOpen, onSetup }: {
  date: string
  setDate: (d: string) => void
  onOpen: (deviceId: string) => void
  onSetup: () => void
}) {
  const { data, isLoading, error } = useQuery<OverviewData>({
    queryKey: ['workmon-overview', date],
    queryFn: () => api.get('/workmon/overview', { params: { date } }).then(r => r.data.data),
    refetchInterval: date === todayUz() ? 60 * 1000 : false,
  })

  if (isLoading) return <div className="h-64 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
  if (error || !data) return <p className="text-sm text-red-600">Ma'lumotni yuklab bo'lmadi</p>

  if (data.people.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-10 text-center space-y-3">
        <Monitor className="w-10 h-10 mx-auto text-gray-300" />
        <p className="font-medium text-gray-700 dark:text-gray-200">Hali birorta kompyuter ulanmagan</p>
        <p className="text-sm text-gray-500">Xodimni qo'shing, unga kod bering. U kompyuterida dasturni o'rnatib, rozilik bildiradi.</p>
        <button type="button" onClick={onSetup} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-700">Kompyuter ulash</button>
      </div>
    )
  }

  const t = data.totals
  const lunch = data.schedule.lunchStart ? `, tushlik ${data.schedule.lunchStart}–${data.schedule.lunchEnd}` : ''
  // Tartib: hozir ishlayotgan → bo'sh → o'chiq; ichida — faollik bo'yicha emas, ism bo'yicha (ochiq reyting yo'q)
  const order = { active: 0, idle: 1, offline: 2 } as Record<string, number>
  const people = [...data.people].sort((a, b) =>
    (data.isToday ? (order[a.live ?? 'offline'] - order[b.live ?? 'offline']) : 0) || a.employeeName.localeCompare(b.employeeName))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DayPicker date={date} onChange={setDate} />
        <p className="text-xs text-gray-500">Ish vaqti {data.schedule.workStart}–{data.schedule.workEnd}{lunch}. Faqat ish vaqti yoziladi.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {data.isToday ? (
          <>
            <Stat label="Hozir ishlayapti" value={t.active} tone="text-green-600" />
            <Stat label="Bo'sh turibdi" value={t.idle} tone="text-amber-600" />
            <Stat label="O'chiq" value={t.offline} tone="text-gray-500" />
          </>
        ) : (
          <>
            <Stat label="Kelgan" value={`${t.came} / ${t.devices}`} />
            <Stat label="Kech kelgan" value={t.late} tone={t.late ? 'text-amber-600' : undefined} />
            <Stat label="Chalg'ish (jami)" value={mins(t.distractionMin)} tone={t.distractionMin ? 'text-red-600' : undefined} />
          </>
        )}
        <Stat label="O'rtacha faol vaqt" value={mins(t.avgActiveMin)} />
      </div>
      {data.isToday && (
        <p className="text-sm text-gray-500">
          Bugun kelgan: <b>{t.came}</b> / {t.devices}
          {t.late > 0 && <> · kech kelgan: <b className="text-amber-600">{t.late}</b></>}
          {t.distractionMin > 0 && <> · chalg'ish jami: <b className="text-red-600">{mins(t.distractionMin)}</b></>}
          <span className="text-xs text-gray-400"> · har daqiqada yangilanadi</span>
        </p>
      )}

      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {people.map(p => <PersonCard key={p.deviceId} p={p} isToday={data.isToday} onOpen={() => onOpen(p.deviceId)} />)}
      </div>
      <TimelineLegend />
    </div>
  )
}
