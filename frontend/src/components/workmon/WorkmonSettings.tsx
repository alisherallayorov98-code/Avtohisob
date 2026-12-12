// Ish vaqti va yozish qoidalari. Agent sozlamani har yuborishda yangilab oladi.
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { cn } from '../../lib/utils'
import { errText, type Schedule } from './WorkmonParts'

const DAYS = [
  { n: 1, l: 'Du' }, { n: 2, l: 'Se' }, { n: 3, l: 'Cho' }, { n: 4, l: 'Pa' }, { n: 5, l: 'Ju' }, { n: 6, l: 'Sha' }, { n: 0, l: 'Ya' },
]
const input = 'px-3 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800'

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid md:grid-cols-[220px_1fr] gap-2 md:gap-4 py-3">
      <div>
        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{label}</p>
        {hint && <p className="text-xs text-gray-500">{hint}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

export default function WorkmonSettings() {
  const qc = useQueryClient()
  const { data } = useQuery<Schedule & { consentText: string }>({
    queryKey: ['workmon-settings'],
    queryFn: () => api.get('/workmon/settings').then(r => r.data.data),
  })
  const [s, setS] = useState<Schedule | null>(null)
  const [lunch, setLunch] = useState(true)
  useEffect(() => {
    if (data) { setS(data); setLunch(!!data.lunchStart) }
  }, [data])

  const save = useMutation({
    mutationFn: (body: Schedule) => api.put('/workmon/settings', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workmon-settings'] })
      qc.invalidateQueries({ queryKey: ['workmon-overview'] })
      toast.success('Saqlandi — kompyuterlar 1 daqiqada yangi sozlamani oladi')
    },
    onError: (e) => toast.error(errText(e)),
  })

  if (!s) return <div className="h-64 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
  const set = (p: Partial<Schedule>) => setS({ ...s, ...p })
  const toggleDay = (n: number) => set({ workDays: s.workDays.includes(n) ? s.workDays.filter(d => d !== n) : [...s.workDays, n] })

  const submit = () => save.mutate({
    ...s,
    lunchStart: lunch ? (s.lunchStart || '13:00') : null,
    lunchEnd: lunch ? (s.lunchEnd || '14:00') : null,
  })

  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 divide-y divide-gray-100 dark:divide-gray-700">
      <Row label="Ish vaqti" hint="Faqat shu oraliqda yoziladi">
        <input type="time" value={s.workStart} onChange={e => set({ workStart: e.target.value })} className={input} />
        <span className="text-gray-400">—</span>
        <input type="time" value={s.workEnd} onChange={e => set({ workEnd: e.target.value })} className={input} />
      </Row>
      <Row label="Tushlik" hint="Tushlik vaqtida hech narsa yozilmaydi">
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={lunch} onChange={e => setLunch(e.target.checked)} />bor
        </label>
        {lunch && (
          <>
            <input type="time" value={s.lunchStart ?? '13:00'} onChange={e => set({ lunchStart: e.target.value })} className={input} />
            <span className="text-gray-400">—</span>
            <input type="time" value={s.lunchEnd ?? '14:00'} onChange={e => set({ lunchEnd: e.target.value })} className={input} />
          </>
        )}
      </Row>
      <Row label="Ish kunlari">
        {DAYS.map(d => (
          <button key={d.n} type="button" onClick={() => toggleDay(d.n)}
            className={cn('w-11 py-1.5 text-sm rounded-lg border',
              s.workDays.includes(d.n) ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-200 dark:border-gray-600 text-gray-500')}>
            {d.l}
          </button>
        ))}
      </Row>
      <Row label="Bo'sh deb hisoblash" hint="Sichqoncha va klaviatura shuncha vaqt tegilmasa">
        <select value={s.idleSec} onChange={e => set({ idleSec: Number(e.target.value) })} className={input}>
          {[60, 120, 180, 300, 600, 900].map(v => <option key={v} value={v}>{v / 60} daqiqa</option>)}
        </select>
      </Row>
      <Row label="Oyna sarlavhalari" hint="Masalan hujjat nomi. Shaxsiy ma'lumot chiqishi mumkin — odatda o'chiq">
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.trackTitles} onChange={e => set({ trackTitles: e.target.checked })} />
          yozilsin
        </label>
        {s.trackTitles && <span className="text-xs text-amber-600">Buni xodimlarga ham aytib qo'ying.</span>}
      </Row>
      <Row label="Saqlash muddati" hint="Eski yozuvlar har kecha o'chiriladi">
        <select value={s.retentionDays} onChange={e => set({ retentionDays: Number(e.target.value) })} className={input}>
          {[30, 60, 90, 180, 365].map(v => <option key={v} value={v}>{v} kun</option>)}
        </select>
      </Row>
      <div className="py-3 flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500">Hech qachon yozilmaydi: klaviatura matni, parollar, ekran rasmlari, yozishmalar, sayt ichidagi sahifa manzili.</p>
        <button type="button" onClick={submit} disabled={save.isPending}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-700 disabled:opacity-50 shrink-0">
          Saqlash
        </button>
      </div>
    </section>
  )
}
