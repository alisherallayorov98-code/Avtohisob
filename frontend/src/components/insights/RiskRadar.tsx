// Xavf radari — robot OLDINDAGI voqealarni sanasi bilan aytadi: 30 kunlik chiziq va mashina bo'yicha reja.
// Hisob serverda (backend/src/lib/insights/risk), bu yerda faqat ko'rsatish va amallar.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  AlertOctagon, FileText, Droplets, Cog, Cpu, CircleDot, Package, ShieldCheck, Satellite, ChevronDown, Send, EyeOff,
  Wrench, PenLine, ArrowRight, Check, CheckCircle2,
} from 'lucide-react'
import api from '../../lib/api'
import { cn, formatDate } from '../../lib/utils'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import QuickForm from './QuickForm'
import RecordModal from './RecordModal'
import { CONFIDENCE, MiniTable, type Confidence, type Evidence, type EvidenceRef, type Finding, type QuickAction } from './parts'

type Kind = 'safety' | 'document' | 'service' | 'wear' | 'engine' | 'tire' | 'stock' | 'warranty' | 'gps'
export type Level = 'stop' | 'week' | 'month'

export interface Risk {
  key: string; kind: Kind; level: Level; vehicleId: string | null; plate: string | null; title: string; why: string
  consequence: string; todo: string; dueAt: string | null; daysLeft: number | null; confidence: Confidence; basis: string
  evidence: Evidence; action: { label: string; path: string }; quick?: QuickAction; stock?: { ok: boolean; text: string }
}
export interface VehiclePlan {
  vehicleId: string; plate: string; model: string; branchId: string; level: Level; dueAt: string | null; daysLeft: number | null
  moving: boolean | null; risks: Risk[]; visit: { before: string | null; jobs: string[]; alsoSoon: string[] } | null
}
export interface RiskData {
  plans: VehiclePlan[]; org: Risk[]; stale: number; counts: Record<Level, number>
  track: { prevented: number; late: number; happened: number; open: number; avgLeadDays: number | null; sinceDays: number }
  journal: Array<{ title: string; status: string; closedAt: string }>
  sent: Record<string, string>
}

const KIND: Record<Kind, { label: string; icon: React.ElementType }> = {
  safety: { label: 'Xavfsizlik', icon: AlertOctagon }, document: { label: 'Hujjat', icon: FileText }, service: { label: 'Moy va filtr', icon: Droplets },
  wear: { label: 'Qism yeyilishi', icon: Cog }, engine: { label: 'Dvigatel', icon: Cpu }, tire: { label: 'Shina', icon: CircleDot },
  stock: { label: 'Ombor', icon: Package }, warranty: { label: 'Kafolat', icon: ShieldCheck }, gps: { label: 'GPS', icon: Satellite },
}
const LEVEL: Record<Level, { title: string; hint: string; dot: string; text: string; tile: string }> = {
  stop: { title: "Hozir yo'lga chiqmasin", hint: 'Avval shularni hal qiling', dot: 'bg-red-500', text: 'text-red-700 dark:text-red-300', tile: 'bg-red-600 text-white' },
  week: { title: '7 kun ichida', hint: "Shu haftaga rejalang", dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300', tile: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200' },
  month: { title: '30 kun ichida', hint: 'Oldindan tayyorlaning', dot: 'bg-sky-500', text: 'text-sky-700 dark:text-sky-300', tile: 'bg-sky-50 text-sky-900 dark:bg-sky-900/30 dark:text-sky-200' },
}
const MON = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek']
const errText = (e: any) => e?.response?.data?.error || e?.response?.data?.message || 'Xatolik'
const PAGE = 12

/** Sarlavhadagi bitta jumla: bugun nima qilish kerak */
export function briefing(d: RiskData): string {
  const { stop, week, month } = d.counts
  if (stop && week) return `${stop} ta mashina hozir yo'lga chiqmasligi kerak, yana ${week} tasini shu hafta ko'rish kerak.`
  if (stop) return `${stop} ta mashina hozir yo'lga chiqmasligi kerak.`
  if (week) return `Shu hafta ${week} ta mashinaga e'tibor kerak.`
  if (month) return `Shu hafta tinch. 30 kun ichida ${month} ta mashinani rejalang.`
  return "Oldindagi 30 kunda kiritilgan ma'lumotlar bo'yicha xavf ko'rinmayapti."
}

export function TrackRecord({ d, onOpen }: { d: RiskData; onOpen: () => void }) {
  const t = d.track
  const closed = t.prevented + t.late + t.happened
  if (!closed) return (
    <p className="text-sm text-gray-500 dark:text-gray-400">Robot hozir {t.open} ta xavfni kuzatmoqda. Har biri qanday tugaganini shu yerda ko'rsatadi.</p>
  )
  return (
    <button onClick={onOpen} className="text-left group">
      <p className="text-sm text-gray-500 dark:text-gray-400">Robot aytganidan keyin, {t.sinceDays} kunda</p>
      <p className="mt-1 text-gray-900 dark:text-white"><b className="text-2xl tabular-nums">{t.prevented}</b> tasi vaqtida hal bo'ldi</p>
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {t.late} tasi kechikdi{t.happened ? `, ${t.happened} marta baribir buzildi` : ''}{t.avgLeadDays ? ` · o'rtacha ${t.avgLeadDays} kunda` : ''}
      </p>
      <span className="text-sm text-blue-600 dark:text-blue-400 group-hover:underline">Ro'yxatni ko'rish</span>
    </button>
  )
}

/** 30 kunlik chiziq: qaysi kuni nechta muddat keladi. Kun bosilsa — ro'yxat o'sha kunga toraytiriladi */
function Timeline({ risks, day, onDay }: { risks: Risk[]; day: number | null; onDay: (d: number | null) => void }) {
  const buckets = useMemo(() => {
    const b: Risk[][] = Array.from({ length: 31 }, () => [])
    for (const r of risks) if (r.daysLeft != null && r.daysLeft <= 30) b[Math.max(0, r.daysLeft)].push(r)
    return b
  }, [risks])
  const max = Math.max(1, ...buckets.map(b => b.length))
  return (
    <div className="overflow-x-auto -mx-1 px-3">
      <div className="flex items-end gap-1 min-w-[640px]" role="group" aria-label="30 kunlik muddatlar">
        {buckets.map((b, i) => {
          const d = new Date(Date.now() + i * 86400000)
          const tone = i <= 0 ? 'bg-red-500' : i <= 7 ? 'bg-amber-500' : 'bg-sky-500'
          const label = i === 0 ? 'Bugun yoki oʻtgan' : formatDate(d)
          return (
            <button key={i} disabled={!b.length} onClick={() => onDay(day === i ? null : i)} aria-pressed={day === i}
              title={b.length ? `${label}: ${b.length} ta\n${b.slice(0, 6).map(r => `${r.plate || ''} ${r.title}`).join('\n')}` : label}
              className={cn('flex-1 min-w-[18px] rounded-md pt-1 pb-0.5 flex flex-col items-center justify-end h-24 transition-colors',
                b.length && 'hover:bg-gray-100 dark:hover:bg-gray-700/60', day === i && 'bg-gray-100 dark:bg-gray-700', day != null && day !== i && 'opacity-50')}>
              {b.length > 0 && <span className="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">{b.length}</span>}
              <span className={cn('w-full max-w-[22px] rounded-sm mt-0.5', b.length ? tone : 'bg-gray-200 dark:bg-gray-700')} style={{ height: b.length ? 8 + (b.length / max) * 36 : 3 }} />
              <span className={cn('mt-1 text-[11px] leading-tight tabular-nums whitespace-nowrap', i % 5 === 0 ? 'text-gray-600 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500')}>
                {i === 0 ? 'bugun' : d.getDate() === 1 ? MON[d.getMonth()] : d.getDate()}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function RiskItem({ r, onHide, onChanged }: { r: Risk; onHide: (r: Risk) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(false)
  const [ref, setRef] = useState<EvidenceRef | null>(null)
  const K = KIND[r.kind], C = CONFIDENCE[r.confidence]
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex gap-3">
        <K.icon className={cn('w-5 h-5 mt-0.5 flex-shrink-0', LEVEL[r.level].text)} aria-label={K.label} />
        <div className="flex-1 min-w-0">
          <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full text-left flex items-start gap-2 group">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-gray-900 dark:text-white group-hover:underline underline-offset-2">{r.title}</span>
              <span className="block text-sm text-gray-600 dark:text-gray-300 mt-0.5">{r.why}</span>
            </span>
            {r.confidence === 'guess' && <span className={cn('mt-0.5 text-xs px-1.5 py-0.5 rounded border flex-shrink-0', C.cls)}>{C.label}</span>}
            <ChevronDown className={cn('w-4 h-4 mt-1 text-gray-400 flex-shrink-0 transition-transform', open && 'rotate-180')} />
          </button>
          {r.stock && (
            <p className={cn('mt-1 inline-flex items-center gap-1.5 text-sm', r.stock.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400')}>
              <Package className="w-4 h-4 flex-shrink-0" /> {r.stock.text}
            </p>
          )}
          {open && (
            <div className="mt-2 space-y-3 rounded-lg bg-gray-50 dark:bg-gray-900/40 p-3 text-sm">
              <p className="text-gray-800 dark:text-gray-200"><b>Qilinmasa:</b> {r.consequence}</p>
              <p className="text-gray-800 dark:text-gray-200"><b>Nima qilish kerak:</b> {r.todo}</p>
              <p className="text-gray-600 dark:text-gray-400"><b>{C.label}.</b> {r.basis}</p>
              <div>
                {r.evidence.note && <p className="text-xs text-gray-500 mb-1">{r.evidence.note}</p>}
                <MiniTable columns={r.evidence.columns} rows={r.evidence.rows} refs={r.evidence.refs} highlight={r.evidence.highlight} onOpen={setRef} />
              </div>
              {form && r.quick && r.vehicleId
                ? <QuickForm finding={{ vehicleId: r.vehicleId, quick: r.quick } as Finding} onCancel={() => setForm(false)} onDone={() => { setForm(false); onChanged() }} />
                : (
                  <div className="flex flex-wrap gap-2">
                    {r.quick && r.vehicleId && <Button size="sm" icon={<PenLine className="w-3.5 h-3.5" />} onClick={() => setForm(true)}>Bajarildi — kiritish</Button>}
                    <Link to={r.action.path} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800">
                      {r.action.label} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Button size="sm" variant="ghost" className="dark:text-gray-300 dark:hover:bg-gray-700" icon={<EyeOff className="w-3.5 h-3.5" />} onClick={() => onHide(r)}>Kuzatilmasin</Button>
                  </div>
                )}
            </div>
          )}
        </div>
      </div>
      <RecordModal target={ref} highlight={r.evidence.highlight} onClose={() => setRef(null)} />
    </li>
  )
}

export function PlanCard({ p, branch, sentAt, onHide, onChanged, showPlate = true }: {
  p: VehiclePlan; branch?: string; sentAt?: string; onHide: (r: Risk) => void; onChanged: () => void; showPlate?: boolean
}) {
  const L = LEVEL[p.level]
  const due = p.dueAt ? new Date(p.dueAt) : null
  const send = useMutation({
    mutationFn: () => api.post(`/insights/risk/send/${p.vehicleId}`).then(r => r.data.data as { users: number }),
    onSuccess: d => { toast.success(`Filialga yuborildi (${d.users} xodim)`); onChanged() },
    onError: e => toast.error(errText(e)),
  })
  return (
    <article className="rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-4 flex flex-col sm:flex-row gap-4">
      <div className={cn('sm:w-24 flex-shrink-0 rounded-lg px-3 py-2 flex sm:flex-col items-baseline sm:items-center sm:justify-center gap-2 sm:gap-0 sm:text-center self-start', L.tile)}>
        {p.level === 'stop' ? <><AlertOctagon className="w-6 h-6 self-center" /><span className="text-sm font-semibold sm:mt-1">To'xtating</span></>
          : due ? <>
            <span className="text-2xl font-bold leading-none tabular-nums">{p.daysLeft! < 0 ? '!' : due.getDate()}</span>
            <span className="text-sm">{p.daysLeft! < 0 ? "o'tgan" : MON[due.getMonth()]}</span>
            {p.daysLeft! >= 0 && <span className="text-xs sm:mt-1">{p.daysLeft === 0 ? 'bugun' : `${p.daysLeft} kun`}</span>}
          </> : <><Wrench className="w-5 h-5 self-center" /><span className="text-sm sm:mt-1">Ko'rikka</span></>}
      </div>
      <div className="flex-1 min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showPlate ? (
            <p className="text-sm text-gray-600 dark:text-gray-300">
              <Link to={`/insights/vehicle/${p.vehicleId}`} className="font-mono text-base font-bold text-gray-900 dark:text-white hover:underline">{p.plate}</Link>
              <span className="ml-2">{[p.model, branch].filter(Boolean).join(' · ')}</span>
              {p.moving != null && <span className={cn('ml-2', p.moving && p.level === 'stop' && 'font-semibold text-red-700 dark:text-red-400')}>· {p.moving ? 'yurmoqda' : 'turibdi'}</span>}
            </p>
          ) : <span />}
          {sentAt
            ? <span className="inline-flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check className="w-4 h-4" /> Filialga yuborilgan, {formatDate(sentAt)}</span>
            : <Button size="sm" variant={p.level === 'stop' ? 'primary' : 'outline'} className={p.level === 'stop' ? '' : 'dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-700'}
                loading={send.isPending} icon={<Send className="w-3.5 h-3.5" />} onClick={() => send.mutate()}>Filialga yuborish</Button>}
        </div>
        <ul className="divide-y divide-gray-100 dark:divide-gray-700">
          {p.risks.map(r => <RiskItem key={r.key} r={r} onHide={onHide} onChanged={onChanged} />)}
        </ul>
        {p.visit && (
          <p className="flex gap-2 rounded-lg bg-indigo-50 dark:bg-indigo-900/20 px-3 py-2 text-sm text-indigo-950 dark:text-indigo-100">
            <Wrench className="w-4 h-4 mt-0.5 flex-shrink-0 text-indigo-600 dark:text-indigo-300" />
            <span>
              <b>Bir kirishda{p.visit.before && new Date(p.visit.before) > new Date() ? ` (${formatDate(p.visit.before)} gacha)` : ''}:</b> {p.visit.jobs.join(', ')}.
              {p.visit.alsoSoon.length > 0 && <> Yo'l-yo'lakay: {p.visit.alsoSoon.join(', ')} — muddati 45 kun ichida keladi.</>}
            </span>
          </p>
        )}
      </div>
    </article>
  )
}

export function HideRiskModal({ risk, onClose, onDone }: { risk: Risk | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [days, setDays] = useState(30)
  const m = useMutation({
    mutationFn: () => api.post('/insights/risk/dismiss', { key: risk!.key, reason, days }),
    onSuccess: () => { toast.success('Yashirildi'); setReason(''); onClose(); onDone() },
    onError: e => toast.error(errText(e)),
  })
  if (!risk) return null
  return (
    <Modal open onClose={onClose} title="Bu xavf kuzatilmasin" size="md" footer={
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Bekor qilish</Button>
        <Button loading={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>Yashirish</Button>
      </div>}>
      <div className="space-y-4 text-sm">
        <p className="text-gray-800 dark:text-gray-200">{risk.plate} — {risk.title}</p>
        <label className="block"><span className="block mb-1 text-gray-700 dark:text-gray-300">Qancha vaqtga</span>
          <select value={days} onChange={e => setDays(Number(e.target.value))} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2">
            <option value={7}>7 kun</option><option value={30}>30 kun</option><option value={90}>90 kun</option>
          </select></label>
        <label className="block"><span className="block mb-1 text-gray-700 dark:text-gray-300">Sabab</span>
          <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={500} placeholder="Masalan: usta ko'rdi, kolodka yaxshi"
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2" /></label>
        <p className="text-gray-500">Faqat shu holat yashiriladi — keyingi muddat kelganda robot yana aytadi.</p>
      </div>
    </Modal>
  )
}

const OUTCOME: Record<string, { label: string; cls: string }> = {
  prevented: { label: "Vaqtida hal bo'ldi", cls: 'text-emerald-700 dark:text-emerald-400' },
  late: { label: 'Kechikdi', cls: 'text-amber-700 dark:text-amber-400' },
  happened: { label: 'Baribir buzildi', cls: 'text-red-700 dark:text-red-400' },
}
export function JournalModal({ d, open, onClose }: { d: RiskData; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Robot aytgan xavflar qanday tugadi" size="lg">
      <ul className="divide-y divide-gray-100 dark:divide-gray-700 text-sm">
        {d.journal.map((j, i) => (
          <li key={i} className="py-2.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="text-gray-900 dark:text-gray-100 min-w-0">{j.title}</span>
            <span className="text-gray-500 whitespace-nowrap"><b className={OUTCOME[j.status]?.cls}>{OUTCOME[j.status]?.label}</b> · {formatDate(j.closedAt)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-gray-500">Oxirgi 20 tasi. Belgilari o'zi yo'qolgan yoki bajarilgani tasdiqlanmagan xavflar bu hisobga kirmaydi.</p>
    </Modal>
  )
}

export default function RiskRadar({ d, branches, onChanged, onQuestions }: {
  d: RiskData; branches: Array<{ id: string; name: string }>; onChanged: () => void; onQuestions: () => void
}) {
  const [day, setDay] = useState<number | null>(null)
  const [kind, setKind] = useState<Kind | ''>('')
  const [hiding, setHiding] = useState<Risk | null>(null)
  const [limit, setLimit] = useState<Record<Level, number>>({ stop: PAGE, week: PAGE, month: PAGE })
  const all = useMemo(() => [...d.plans.flatMap(p => p.risks), ...d.org], [d])
  const kinds = useMemo(() => (Object.keys(KIND) as Kind[]).map(k => ({ k, n: all.filter(r => r.kind === k).length })).filter(x => x.n), [all])
  const branchName = useMemo(() => new Map(branches.map(b => [b.id, b.name])), [branches])
  const match = (r: Risk) => (!kind || r.kind === kind) && (day == null || (r.daysLeft != null && Math.max(0, r.daysLeft) === day))
  const plans = d.plans.filter(p => p.risks.some(match))
  const org = d.org.filter(match)

  if (!all.length) return (
    <div className="rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-8 text-center">
      <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
      <p className="mt-3 font-semibold text-gray-900 dark:text-white">30 kunlik xavf topilmadi</p>
      <p className="mt-1 text-sm text-gray-500 max-w-lg mx-auto">Robot faqat kiritilgan ma'lumotdan hisoblaydi: moy va filtr muddatlari, sug'urta, texosmotr sanalari va ta'mir tarixi qancha to'liq bo'lsa, shuncha aniq aytadi.</p>
      <Button className="mt-4" variant="outline" onClick={onQuestions}>Yetishmayotgan ma'lumotlarni ko'rish</Button>
    </div>
  )

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-4 space-y-3">
        <h2 className="font-semibold text-gray-900 dark:text-white">Muddatlar qaysi kunga to'g'ri keladi</h2>
        <Timeline risks={all.filter(r => !kind || r.kind === kind)} day={day} onDay={setDay} />
        <div className="flex flex-wrap gap-2">
          {kinds.map(({ k, n }) => {
            const I = KIND[k].icon
            return (
              <button key={k} aria-pressed={kind === k} onClick={() => { setKind(kind === k ? '' : k); setDay(null) }}
                className={cn('inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full border transition-colors', kind === k
                  ? 'bg-gray-900 border-gray-900 text-white dark:bg-white dark:text-gray-900' : 'border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700')}>
                <I className="w-4 h-4" /> {KIND[k].label} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            )
          })}
          {(day != null || kind) && <button onClick={() => { setDay(null); setKind('') }} className="text-sm text-blue-600 dark:text-blue-400 px-2 hover:underline">Hammasini ko'rsatish</button>}
        </div>
      </section>

      {(['stop', 'week', 'month'] as Level[]).map(l => {
        const ps = plans.filter(p => p.level === l)
        const os = org.filter(r => r.level === l)
        if (!ps.length && !os.length) return null
        return (
          <section key={l} className="space-y-3">
            <h2 className="flex items-baseline gap-2 text-lg font-bold text-gray-900 dark:text-white">
              <span className={cn('w-2.5 h-2.5 rounded-full self-center', LEVEL[l].dot)} /> {LEVEL[l].title}
              <span className="text-sm font-normal text-gray-500">{LEVEL[l].hint}</span>
            </h2>
            {ps.slice(0, limit[l]).map(p => (
              <PlanCard key={p.vehicleId} p={p} branch={branches.length > 1 ? branchName.get(p.branchId) : undefined}
                sentAt={p.risks.every(r => d.sent[r.key]) ? d.sent[p.risks[0].key] : undefined} onHide={setHiding} onChanged={onChanged} />
            ))}
            {ps.length > limit[l] && <Button variant="outline" className="w-full dark:text-gray-200 dark:border-gray-600" onClick={() => setLimit(x => ({ ...x, [l]: x[l] + 30 }))}>Yana {ps.length - limit[l]} ta mashina</Button>}
            {os.length > 0 && (
              <div className="rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-4">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">Ombor va tizim</h3>
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">{os.map(r => <RiskItem key={r.key} r={r} onHide={setHiding} onChanged={onChanged} />)}</ul>
              </div>
            )}
          </section>
        )
      })}

      {d.stale > 0 && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {d.stale} ta muddat ancha oldin o'tgan — ko'pincha ish qilingan, lekin kiritilmagan bo'ladi. Ular xavf emas, <button onClick={onQuestions} className="text-blue-600 dark:text-blue-400 hover:underline">savollar</button> orasida.
        </p>
      )}
      <HideRiskModal risk={hiding} onClose={() => setHiding(null)} onDone={onChanged} />
    </div>
  )
}
