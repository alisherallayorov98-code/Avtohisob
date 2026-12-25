import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  ShieldCheck, Upload, Download, Search, X, RefreshCw, CheckCheck, Undo2, Trash2, AlertTriangle, Wrench, CheckCircle2, Clock, Settings2, Sparkles, MessageSquareWarning, Truck,
} from 'lucide-react'
import buxApi, { downloadFile, errMsg, errorText, saveBlob } from '../lib/buxApi'
import { fmtDay, fmtDateTime, tons, uzToday } from '../lib/format'
import { Card, PageHeader, Button, Badge, Input, Segmented, Empty, Spinner, Modal, Confirm, Plate, Textarea, cx } from '../ui/kit'
import { useBuxCan } from '../BuxApp'
import DidoxCheckModal from './DidoxCheckModal'

type Group = 'problem' | 'waiting' | 'sent' | 'all'
type State = 'sent' | 'draft' | 'rejected' | 'missing' | 'waiting'
export interface Reason { text: string; fix: 'vehicle' | 'customer' | 'settings' | 'invoice'; vehicleId?: string | null; buyerTin?: string | null; invoiceId?: string | null; invoiceNumber?: string | null }
interface Tty {
  id: string; ttnNumber: string; invoiceId: string; invoiceNumber: string; date: string; buyerName: string; buyerTin: string
  plateNumber: string; vehicleId: string | null; quantity: number; state: State; days: number; attempts: number
  batch: { id: string; fileName: string; kind: string } | null; retryBatch: { id: string; fileName: string } | null; retriedAt: string | null
  didoxSource: string | null; didoxNote: string | null; markedBy: string | null; markedAt: string | null; reasons?: Reason[]; issues?: string[]
  didoxError?: string | null; didoxErrorBy?: string | null; reassignedFrom?: string | null; reassignedBy?: string | null
}
interface Hint extends Reason { code: string; weight: number }
interface Pattern { code: string; text: string; count: number; total: number; keys: string[]; fix: Reason['fix']; weight: number }
interface Analysis { hints: Record<string, Hint[]>; patterns: Pattern[]; sentCount: number; problemCount: number }
interface ListRes { data: Tty[]; total: number; counts: { problem: number; waiting: number; sent: number; all: number; waitingOld: number }; settingsErrors: Reason[] }

export const STATE: Record<State, { label: string; cls: string }> = {
  sent: { label: 'Yuborilgan', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  waiting: { label: 'Tasdiq kutilmoqda', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  missing: { label: "O'tmay qolgan", cls: 'bg-rose-50 text-rose-700 ring-rose-200' },
  draft: { label: 'Didox qoralama', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  rejected: { label: 'Rad etilgan', cls: 'bg-rose-50 text-rose-700 ring-rose-200' },
}

/** Sabab → tuzatish sahifasi */
export function fixLink(r: Reason): { to: string; label: string } {
  if (r.fix === 'vehicle' && r.vehicleId) return { to: `/bux/ettn/mashinalar?edit=${r.vehicleId}`, label: 'Mashinani tuzatish' }
  if (r.fix === 'customer' && r.buyerTin) return { to: `/bux/ettn/mijozlar?q=${r.buyerTin}`, label: 'Mijoz manzilini tuzatish' }
  if (r.fix === 'settings') return { to: '/bux/sozlamalar', label: 'Sozlamalar' }
  return { to: `/bux/ettn/fakturalar?status=all${r.invoiceNumber ? `&q=${encodeURIComponent(r.invoiceNumber)}` : ''}`, label: 'Fakturani tuzatish' }
}

export default function TtyPage() {
  const qc = useQueryClient()
  const nav = useNavigate()
  const manage = useBuxCan()('ettn.manage')
  const [params] = useSearchParams()
  const [group, setGroup] = useState<Group>((params.get('group') as Group) || 'problem')
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const batchId = params.get('batch') || ''
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [check, setCheck] = useState(false)
  const [retry, setRetry] = useState<string[] | null>(null)
  const [mark, setMark] = useState<string[] | null>(null)
  const [voidIds, setVoidIds] = useState<string[] | null>(null)
  const [cancel, setCancel] = useState<string[] | null>(null)
  const [errFor, setErrFor] = useState<string[] | null>(null)
  const [reassign, setReassign] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t) }, [q])
  useEffect(() => { setSelected(new Set()) }, [group, debounced, from, to, batchId])

  const filters = { group, q: debounced || undefined, from: from || undefined, to: to || undefined, batchId: batchId || undefined }
  const { data, isLoading, isFetching } = useQuery<ListRes>({
    queryKey: ['bux', 'tty', filters],
    queryFn: async () => (await buxApi.get('/tty', { params: filters })).data,
  })
  const { data: an } = useQuery<Analysis>({
    queryKey: ['bux', 'tty-analysis'],
    queryFn: async () => (await buxApi.get('/tty/analysis')).data.data,
    enabled: group === 'problem' || group === 'all',
  })
  const rows = data?.data || []
  const sel = useMemo(() => rows.filter(r => selected.has(r.id)), [rows, selected])
  const allChecked = rows.length > 0 && rows.every(r => selected.has(r.id))
  const toggle = (id: string) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const refresh = () => qc.invalidateQueries({ queryKey: ['bux'] })

  async function unmark(ids: string[]) {
    try { const r = await buxApi.post('/tty/mark', { ids, sent: false }); toast.success(r.data.message); setSelected(new Set()); refresh() }
    catch (e) { toast.error(errMsg(e)) }
  }
  async function doCancel() {
    setBusy(true)
    try { const r = await buxApi.post('/tty/cancel', { ids: cancel, confirm: true }); toast.success(r.data.message, { duration: 6000 }); setCancel(null); setSelected(new Set()); refresh() }
    catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  async function exportXlsx() {
    try { await downloadFile('/tty/export', `TTY_nazorati_${fmtDay(uzToday())}.xlsx`, Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as any) }
    catch (e) { toast.error(await errorText(e)) }
  }

  const c = data?.counts
  return (
    <div className="bux-rise">
      <PageHeader title="TTY nazorati" icon={<ShieldCheck className="w-5 h-5" />}
        subtitle="Barcha fayllardagi TTY'lar Didox holati bilan — o'tmay qolganlarni tuzatib qayta yuboring"
        actions={<>
          <Button icon={<Download className="w-4 h-4" />} onClick={exportXlsx}>Excel</Button>
          {manage && <Button variant="primary" icon={<Upload className="w-4 h-4" />} onClick={() => setCheck(true)}>Didox arxivini yuklash</Button>}
        </>} />

      {/* Holat kartalari — bosilsa shu bo'lim */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <GroupCard active={group === 'problem'} onClick={() => setGroup('problem')} tone="rose" icon={<AlertTriangle className="w-4 h-4" />} label="Muammoli" value={c?.problem} hint="o'tmagan · rad · miqdori boshqa" />
        <GroupCard active={group === 'waiting'} onClick={() => setGroup('waiting')} tone="sky" icon={<Clock className="w-4 h-4" />} label="Tasdiq kutilmoqda" value={c?.waiting} hint={c?.waitingOld ? `${c.waitingOld} tasi 3 kundan ko'p` : "Didox arxivi bilan tekshiring"} />
        <GroupCard active={group === 'sent'} onClick={() => setGroup('sent')} tone="emerald" icon={<CheckCircle2 className="w-4 h-4" />} label="Yuborilgan" value={c?.sent} hint="Didox'da bor" />
        <GroupCard active={group === 'all'} onClick={() => setGroup('all')} tone="slate" icon={<ShieldCheck className="w-4 h-4" />} label="Hammasi" value={c?.all} hint="barcha TTY'lar" />
      </div>

      {!!data?.settingsErrors?.length && group === 'problem' && (
        <div className="mb-4 rounded-2xl bg-rose-50 ring-1 ring-rose-200 p-4 text-sm text-rose-800">
          <p className="font-medium flex items-center gap-2"><Settings2 className="w-4 h-4" /> Sozlamalardagi kamchilik — hamma TTY'ga ta'sir qiladi:</p>
          <ul className="mt-1.5 space-y-1">{data.settingsErrors.map(e => <li key={e.text}>• {e.text}</li>)}</ul>
          <Button size="sm" className="mt-3" onClick={() => nav('/bux/sozlamalar')}>Sozlamalarni ochish</Button>
        </div>
      )}

      {group === 'problem' && an && an.patterns.length > 0 && <AnalysisPanel an={an} onFix={(to) => nav(to)} />}

      <Card>
        <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100">
          <Segmented size="sm" value={group} onChange={setGroup} options={[
            { value: 'problem', label: `Muammoli${c ? ` ${c.problem}` : ''}` }, { value: 'waiting', label: `Kutilmoqda${c ? ` ${c.waiting}` : ''}` },
            { value: 'sent', label: `Yuborilgan${c ? ` ${c.sent}` : ''}` }, { value: 'all', label: 'Hammasi' },
          ]} />
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" value={from} onChange={e => setFrom(e.target.value)} className="w-[150px]" title="Sanadan" />
            <Input type="date" value={to} onChange={e => setTo(e.target.value)} className="w-[150px]" title="Sanagacha" />
            <div className="relative w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input value={q} onChange={e => setQ(e.target.value)} placeholder="TTY, faktura, mijoz, mashina…" className="pl-9" />
            </div>
            {(from || to || q || batchId) && <Button size="sm" variant="ghost" icon={<X className="w-3.5 h-3.5" />} onClick={() => { setFrom(''); setTo(''); setQ(''); if (batchId) nav('/bux/ettn/tty', { replace: true }) }}>Tozalash</Button>}
          </div>
        </div>
        {batchId && <p className="px-4 py-2 text-xs text-indigo-700 bg-indigo-50/60 border-b border-indigo-100">Faqat bitta fayl TTY'lari ko'rsatilmoqda</p>}

        {isLoading ? <Spinner /> : rows.length === 0 ? (
          <Empty icon={<CheckCircle2 className="w-6 h-6" />}
            title={group === 'problem' ? "Muammoli TTY yo'q" : group === 'waiting' ? "Tasdiq kutayotgan TTY yo'q" : "TTY topilmadi"}
            text={group === 'problem' ? "Didox arxivini yuklab turing — o'tmay qolganlar shu yerda chiqadi." : undefined} />
        ) : (
          <div className={cx('overflow-x-auto', isFetching && 'opacity-70')}>
            <table className="bux-table w-full text-sm min-w-[980px]">
              <thead>
                <tr>
                  {manage && <th className="w-10"><input type="checkbox" className="rounded accent-indigo-600" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(rows.map(r => r.id)))} /></th>}
                  <th>TTY</th><th>Mijoz</th><th>Mashina</th><th className="text-right">Miqdor</th><th>Didox holati</th><th>Sabab / izoh</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className={cx(selected.has(r.id) && '!bg-indigo-50/60', manage && 'cursor-pointer')} onClick={() => manage && toggle(r.id)}>
                    {manage && <td onClick={e => e.stopPropagation()}><input type="checkbox" className="rounded accent-indigo-600" checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>}
                    <td className="whitespace-nowrap">
                      <p className="font-medium text-slate-900">{r.ttnNumber}</p>
                      <p className="text-xs text-slate-500">{fmtDay(r.date)} · faktura № {r.invoiceNumber}</p>
                    </td>
                    <td className="max-w-[240px]"><p className="truncate text-slate-800">{r.buyerName}</p><p className="text-xs text-slate-500 tabular-nums">{r.buyerTin}</p></td>
                    <td><Plate value={r.plateNumber} small />{r.reassignedFrom && <p className="text-[11px] text-slate-500 mt-1" title={r.reassignedBy || ''}>avval: {r.reassignedFrom}</p>}</td>
                    <td className="text-right font-semibold tabular-nums whitespace-nowrap">{tons(r.quantity)} t</td>
                    <td className="whitespace-nowrap">
                      <Badge className={STATE[r.state].cls}>{STATE[r.state].label}</Badge>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {r.attempts > 1 && <span className="font-medium text-indigo-600">{r.attempts}-urinish · </span>}
                        {r.state !== 'sent' && <span className={cx(r.days >= 3 && 'text-rose-600 font-medium')}>{r.days} kun</span>}
                        {r.state === 'sent' && r.didoxSource === 'manual' && <span>qo'lda belgilangan</span>}
                      </p>
                    </td>
                    <td className="max-w-[380px]" onClick={e => e.stopPropagation()}>
                      {!!r.issues?.length && <ul className="space-y-1 mb-1">{r.issues.map(x => <li key={x} className="text-xs font-medium text-rose-800 bg-rose-50 ring-1 ring-rose-200 rounded-lg px-2 py-1 flex items-start gap-1.5"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{x}</li>)}</ul>}
                      {r.didoxNote && <p className="text-xs text-slate-600">“{r.didoxNote}” — {r.markedBy}{r.markedAt ? `, ${fmtDateTime(r.markedAt)}` : ''}</p>}
                      {r.reasons && r.reasons.length > 0 && (
                        <ul className="space-y-1">
                          {r.reasons.map((x, i) => { const l = fixLink(x); return (
                            <li key={i} className="text-xs text-rose-700 flex items-start gap-1.5">
                              <span className="flex-1">{x.text}</span>
                              <button onClick={() => nav(l.to)} className="shrink-0 inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium"><Wrench className="w-3 h-3" />{l.label}</button>
                            </li>
                          ) })}
                        </ul>
                      )}
                      {r.didoxError && <p className="text-xs text-rose-800 bg-rose-50 rounded-lg px-2 py-1 mb-1"><b>Didox:</b> “{r.didoxError}”{r.didoxErrorBy ? ` — ${r.didoxErrorBy}` : ''}</p>}
                      {(an?.hints[r.id] || []).length > 0 && (
                        <ul className="space-y-1 mt-1">
                          {an!.hints[r.id].slice(0, 3).map((x, i) => { const l = fixLink(x); return (
                            <li key={i} className="text-xs text-amber-800 flex items-start gap-1.5">
                              <Sparkles className="w-3 h-3 mt-0.5 shrink-0 text-amber-500" />
                              <span className="flex-1">{x.text}</span>
                              {x.code !== 'text' && <button onClick={() => nav(l.to)} className="shrink-0 inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium"><Wrench className="w-3 h-3" />{l.label}</button>}
                            </li>
                          ) })}
                        </ul>
                      )}
                      {r.reasons && r.reasons.length === 0 && r.state === 'missing' && !(an?.hints[r.id] || []).length && (
                        <p className="text-xs text-emerald-700">Ma'lumot to'g'ri, boshqalardan farqi topilmadi — Didox xato matnini yozing (tizim o'rganadi) yoki qayta yuboring</p>
                      )}
                      {r.state === 'draft' && <p className="text-xs text-amber-700">Didox'da qoralama turibdi — Didox'ning o'zida yuboring</p>}
                      {r.retryBatch && r.state === 'waiting' && <p className="text-xs text-slate-500">Qayta yuborildi: {r.retryBatch.fileName}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && data.total > rows.length && <p className="p-3 text-xs text-slate-500 text-center">Birinchi {rows.length} tasi ko'rsatildi (jami {data.total}) — filtr bilan toraytiring</p>}
          </div>
        )}
      </Card>

      {sel.length > 0 && (
        <div className="fixed bottom-6 left-1/2 md:left-[calc(50%+128px)] -translate-x-1/2 z-30 bux-pop">
          <div className="flex items-center gap-2 pl-5 pr-2 py-2 rounded-2xl bg-slate-900 text-white shadow-2xl shadow-slate-900/30 ring-1 ring-white/10">
            <span className="text-sm whitespace-nowrap"><b className="tabular-nums">{sel.length}</b> ta TTY</span>
            <button onClick={() => setSelected(new Set())} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><X className="w-4 h-4" /></button>
            <div className="w-px h-6 bg-white/15" />
            {sel.some(r => r.state === 'sent' && r.didoxSource === 'manual') &&
              <Button size="sm" className="bg-white/10 text-white ring-white/15 hover:bg-white/20 shadow-none" icon={<Undo2 className="w-3.5 h-3.5" />} onClick={() => unmark(sel.map(r => r.id))}>Belgini olish</Button>}
            {sel.some(r => r.state === 'sent' && r.issues?.length) && <Button size="sm" className="bg-white/10 text-white ring-white/15 hover:bg-white/20 shadow-none" icon={<CheckCheck className="w-3.5 h-3.5" />} onClick={() => setMark(sel.filter(r => r.state === 'sent').map(r => r.id))}>Tekshirildi — to'g'ri</Button>}
            <Button size="sm" className="bg-white/10 text-rose-200 ring-white/15 hover:bg-rose-500/20 shadow-none" icon={<X className="w-3.5 h-3.5" />} onClick={() => setVoidIds(sel.map(r => r.id))}>Didox'da bekor qilindi</Button>
            {sel.some(r => r.state !== 'sent') && <>
              <Button size="sm" className="bg-white/10 text-rose-200 ring-white/15 hover:bg-rose-500/20 shadow-none" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setCancel(sel.map(r => r.id))}>Bekor qilish</Button>
              <Button size="sm" className="bg-white/10 text-white ring-white/15 hover:bg-white/20 shadow-none" icon={<Truck className="w-3.5 h-3.5" />} onClick={() => setReassign(sel.filter(r => r.state !== 'sent').map(r => r.id))}>Mashinani almashtirish</Button>
              <Button size="sm" className="bg-white/10 text-white ring-white/15 hover:bg-white/20 shadow-none" icon={<MessageSquareWarning className="w-3.5 h-3.5" />} onClick={() => setErrFor(sel.filter(r => r.state !== 'sent').map(r => r.id))}>Didox xatosi</Button>
              <Button size="sm" className="bg-white/10 text-white ring-white/15 hover:bg-white/20 shadow-none" icon={<CheckCheck className="w-3.5 h-3.5" />} onClick={() => setMark(sel.filter(r => r.state !== 'sent').map(r => r.id))}>Yuborilgan deb belgilash</Button>
              <Button variant="primary" icon={<RefreshCw className="w-4 h-4" />} onClick={() => setRetry(sel.filter(r => r.state !== 'sent').map(r => r.id))}>Qayta yuborish fayli</Button>
            </>}
          </div>
        </div>
      )}

      {check && <DidoxCheckModal onClose={() => setCheck(false)} />}
      {retry && <RetryDialog ids={retry} onClose={() => setRetry(null)} onDone={() => { setRetry(null); setSelected(new Set()); refresh() }} />}
      {reassign && <ReassignDialog ids={reassign} onClose={() => setReassign(null)}
        onDone={(ids, openRetry) => { setReassign(null); setSelected(new Set()); refresh(); if (openRetry) setRetry(ids) }} />}
      {errFor && <ErrorDialog ids={errFor} initial={rows.find(r => r.id === errFor[0])?.didoxError || ''} onClose={() => setErrFor(null)} onDone={() => { setErrFor(null); setSelected(new Set()); refresh() }} />}
      {mark && <MarkDialog ids={mark} onClose={() => setMark(null)} onDone={() => { setMark(null); setSelected(new Set()); refresh() }} />}
      {voidIds && <MarkDialog cancelled ids={voidIds} onClose={() => setVoidIds(null)} onDone={() => { setVoidIds(null); setSelected(new Set()); refresh() }} />}
      <Confirm open={!!cancel} danger loading={busy} title="TTY'larni bekor qilish" confirmText="Bekor qilish" onClose={() => setCancel(null)} onConfirm={doCancel}
        text={<>Tanlangan <b>{cancel?.length}</b> ta TTY o'chiriladi va boshqa TTY'si qolmagan fakturalar <b>“Kutilmoqda”</b>ga qaytadi — boshqa mashina yoki manzil bilan qayta taqsimlashingiz mumkin. Didox'da yuborilgan TTY'lar tegilmaydi. <b className="text-rose-700">Excel fayli Didox'ga yuklangan bo'lsa, avval Didox'da tekshiring</b> — aks holda yangi TTY ikkinchi marta ketadi.</>} />
    </div>
  )
}

function GroupCard({ active, onClick, tone, icon, label, value, hint }: { active: boolean; onClick: () => void; tone: 'rose' | 'sky' | 'emerald' | 'slate'; icon: React.ReactNode; label: string; value?: number; hint: string }) {
  const t = { rose: 'text-rose-600 bg-rose-50', sky: 'text-sky-600 bg-sky-50', emerald: 'text-emerald-600 bg-emerald-50', slate: 'text-slate-600 bg-slate-100' }[tone]
  return (
    <button onClick={onClick} className={cx('text-left rounded-2xl bg-white p-4 ring-1 transition-all', active ? 'ring-2 ring-indigo-500 shadow-md' : 'ring-slate-200 hover:ring-slate-300')}>
      <div className="flex items-center gap-2"><span className={cx('w-7 h-7 rounded-lg flex items-center justify-center', t)}>{icon}</span><span className="text-sm font-medium text-slate-600">{label}</span></div>
      <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-2">{value ?? '—'}</p>
      <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
    </button>
  )
}

interface DryRow { id: string; ttnNumber: string; invoiceNumber: string; date: string; buyerName: string; plateNumber: string; quantity: number; state: State; attempts: number; reasons?: Reason[] }

/** Qayta yuborish: avval tekshiruv (qaysilari tayyor, qaysilari nima sababdan to'xtaydi), keyin fayl */
export function RetryDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const nav = useNavigate()
  const [includeDraft, setIncludeDraft] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data, isLoading, refetch } = useQuery<{ ready: DryRow[]; blocked: DryRow[]; settingsErrors: Reason[]; needCheck: number; warnings: string[] }>({
    queryKey: ['bux', 'tty-retry-dry', ids, includeDraft],
    queryFn: async () => (await buxApi.post('/tty/retry', { ids, dryRun: true, includeDraft })).data.data,
  })

  async function build() {
    setBusy(true)
    try {
      const res = await buxApi.post('/tty/retry', { ids, includeDraft }, { responseType: 'blob', timeout: 300000 })
      const name = decodeURIComponent(res.headers['x-file-name'] || 'TTN_Didox_qayta.xlsx')
      saveBlob(res.data, name)
      const skipped = Number(res.headers['x-skipped'] || 0)
      toast.success(`Fayl tayyor: ${data?.ready.length} ta TTY${skipped ? ` (${skipped} tasi kirmadi)` : ''}. Didox'ga yuklang, keyin arxivni bu yerda tekshiring.`, { duration: 7000 })
      onDone()
    } catch (e) { toast.error(await errorText(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Qayta yuborish fayli"
      subtitle="TTY raqami va sanasi o'zgarmaydi — fayl HOZIRGI (tuzatilgan) ma'lumot bilan quriladi"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Yopish</Button>
        <Button icon={<RefreshCw className="w-4 h-4" />} onClick={() => refetch()}>Qayta tekshirish</Button>
        <Button variant="primary" loading={busy} disabled={!data?.ready.length} icon={<Download className="w-4 h-4" />} onClick={build}>
          Fayl yaratish{data?.ready.length ? ` (${data.ready.length})` : ''}
        </Button>
      </>}>
      {isLoading || !data ? <Spinner /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-emerald-50 ring-1 ring-emerald-200 px-4 py-3"><p className="text-xs text-emerald-800">Tayyor</p><p className="text-2xl font-semibold text-emerald-800 tabular-nums">{data.ready.length}</p></div>
            <div className="rounded-2xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3"><p className="text-xs text-rose-800">Kirmaydi (tuzatish kerak)</p><p className="text-2xl font-semibold text-rose-800 tabular-nums">{data.blocked.length}</p></div>
          </div>
          {!!data.settingsErrors.length && (
            <div className="rounded-xl bg-rose-50 ring-1 ring-rose-200 p-3 text-sm text-rose-800">
              {data.settingsErrors.map(e => <p key={e.text}>• {e.text}</p>)}
              <Button size="sm" className="mt-2" onClick={() => nav('/bux/sozlamalar')}>Sozlamalarni ochish</Button>
            </div>
          )}
          {data.needCheck > 0 && (
            <label className="flex items-start gap-2 text-sm text-rose-800 bg-rose-50 ring-1 ring-rose-200 rounded-xl p-3 cursor-pointer">
              <input type="checkbox" className="mt-0.5 accent-rose-600" checked={includeDraft} onChange={e => setIncludeDraft(e.target.checked)} />
              <span><b>{data.needCheck} ta TTY Didox'da bo'lishi mumkin.</b> Raqamlarini Didox'da qidirdim, yo'q ekan — faylga qo'shilsin (bor bo'lsa, ikki marta ketadi)</span>
            </label>
          )}
          {!!data.warnings?.length && (
            <ul className="max-h-32 overflow-y-auto text-sm text-amber-800 bg-amber-50 ring-1 ring-amber-200 rounded-xl p-3 space-y-1">{data.warnings.map(w => <li key={w}>{w}</li>)}</ul>
          )}
          {data.blocked.length > 0 && (
            <div>
              <p className="text-sm font-medium text-slate-700 mb-2">Faylga kirmaydiganlar — sababi:</p>
              <div className="max-h-[300px] overflow-y-auto space-y-2">
                {data.blocked.map(b => (
                  <div key={b.id} className="rounded-xl ring-1 ring-slate-200 p-3 text-sm">
                    <p className="font-medium text-slate-900">{b.ttnNumber} <span className="font-normal text-slate-500">· {fmtDay(b.date)} · {b.buyerName} · {b.plateNumber}</span></p>
                    <ul className="mt-1 space-y-1">
                      {(b.reasons || []).map((x, i) => { const l = fixLink(x); return (
                        <li key={i} className="text-xs text-rose-700 flex items-start gap-2">
                          <span className="flex-1">{x.text}</span>
                          {(x.fix !== 'invoice' || x.invoiceNumber) && <button onClick={() => nav(l.to)} className="shrink-0 inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium"><Wrench className="w-3 h-3" />{l.label}</button>}
                        </li>
                      ) })}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-2">Tuzatgach, “Qayta tekshirish”ni bosing.</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function MarkDialog({ ids, cancelled, onClose, onDone }: { ids: string[]; cancelled?: boolean; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState(cancelled ? "Didox'da bekor qilindi" : "Didox'da tekshirildi")
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { const r = await buxApi.post('/tty/mark', { ids, sent: !cancelled, cancelled: !!cancelled, note }); toast.success(r.data.message); onDone() }
    catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" title={cancelled ? "Didox'da bekor qilindi" : "Tekshirildi: Didox'da to'g'ri turibdi"} subtitle={`${ids.length} ta TTY`}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor</Button><Button variant="primary" loading={busy} disabled={note.trim().length < 3} onClick={save}>Belgilash</Button></>}>
      <p className="text-sm text-slate-600 mb-3">{cancelled ? "Bu tugma Didox'da hech narsani bekor qilmaydi. Avval Didox'ning o'zida shu raqamli HAMMA TTY'ni bekor qiling, keyin belgilang — shundan so'ng qayta yuborish yoki saytdan o'chirish mumkin bo'ladi." : "TTY Didox'da borligini, miqdori va tovar qatorlari to'g'riligini o'zingiz tekshirgan bo'lsangiz belgilang. Izoh va kim belgilagani saqlanadi, belgini keyin olib tashlash mumkin."}</p>
      <Textarea value={note} onChange={e => setNote(e.target.value)} rows={3} placeholder="Izoh" />
    </Modal>
  )
}

/** Farq tahlili: o'tmagan TTY'larning o'tganlardan umumiy farqlari (eng ko'p takrorlangani birinchi) */
function AnalysisPanel({ an, onFix }: { an: Analysis; onFix: (to: string) => void }) {
  const page: Record<Reason['fix'], { to: string; label: string }> = {
    vehicle: { to: '/bux/ettn/mashinalar', label: 'Mashinalar' }, customer: { to: '/bux/ettn/mijozlar', label: 'Mijozlar' },
    settings: { to: '/bux/sozlamalar', label: 'Sozlamalar' }, invoice: { to: '/bux/ettn/fakturalar', label: 'Fakturalar' },
  }
  return (
    <div className="mb-4 rounded-2xl bg-gradient-to-br from-amber-50 to-white ring-1 ring-amber-200 p-4">
      <p className="font-medium text-slate-900 flex items-center gap-2"><Sparkles className="w-4 h-4 text-amber-500" /> Farq tahlili</p>
      <p className="text-xs text-slate-500 mt-0.5 mb-3">
        {an.problemCount} ta muammoli TTY {an.sentCount} ta o'tgan TTY bilan solishtirildi. Didox arxivi qancha ko'p tekshirilsa va Didox xato matnlari kiritilsa, tahlil shuncha aniq bo'ladi.
      </p>
      <ul className="space-y-2">
        {an.patterns.slice(0, 6).map(p => (
          <li key={p.code} className="flex items-start gap-3 text-sm">
            <span className="shrink-0 w-14 text-right tabular-nums font-semibold text-amber-700">{p.count}/{p.total}</span>
            <span className="flex-1 text-slate-800">{p.text}</span>
            {p.code !== 'text' && <button onClick={() => onFix(page[p.fix].to)} className="shrink-0 inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 font-medium"><Wrench className="w-3 h-3" />{page[p.fix].label}</button>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Didox bergan xato matni — tizim shundan o'rganadi (shu mashina/tashuvchi/mijozda keyingi faylda ogohlantiradi) */
function ErrorDialog({ ids, initial, onClose, onDone }: { ids: string[]; initial: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  async function save(value: string) {
    setBusy(true)
    try { const r = await buxApi.post('/tty/error', { ids, text: value }); toast.success(r.data.message, { duration: 6000 }); onDone() }
    catch (e) { toast.error(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Didox bergan xato" subtitle={`${ids.length} ta TTY`}
      footer={<>
        {initial && <Button variant="ghost" onClick={() => save('')} loading={busy}>O'chirish</Button>}
        <Button variant="ghost" onClick={onClose}>Bekor</Button>
        <Button variant="primary" loading={busy} disabled={text.trim().length < 3} onClick={() => save(text)}>Saqlash</Button>
      </>}>
      <p className="text-sm text-slate-600 mb-3">Didox import natijasidagi yoki rad etish sababidagi matnni ko'chirib qo'ying. Tizim uni eslab qoladi: shu mashina, tashuvchi yoki mijoz keyingi faylda bo'lsa — fayl yaratishdan oldin ogohlantiradi. Ular Didox'dan o'tgach ogohlantirish o'zi yo'qoladi.</p>
      <Textarea value={text} onChange={e => setText(e.target.value)} rows={4} placeholder="Masalan: Перевозчик не зарегистрирован…" />
    </Modal>
  )
}

interface ROption { id: string; plateNumber: string; vehicleModel: string | null; driverName: string | null; maxCapacity: number; ownerType: string; didoxSent: number; didoxBlocked: string | null; blockers: string[]; warnings: string[] }

/** Didox rad etgan TTY'dagi mashinani almashtirish: TTY raqami/sanasi o'zgarmaydi, keyin qayta yuborish fayli */
function ReassignDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: (ids: string[], openRetry: boolean) => void }) {
  const [pick, setPick] = useState('')
  const [q, setQ] = useState('')
  const [blockOld, setBlockOld] = useState(true)
  const [reason, setReason] = useState<string | null>(null)
  const [openRetry, setOpenRetry] = useState(true)
  const [warn, setWarn] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, isLoading } = useQuery<{ options: ROption[]; current: { id: string; plateNumber: string; didoxBlocked: string | null }[]; suggestedReason: string }>({
    queryKey: ['bux', 'tty-reassign', ids],
    queryFn: async () => (await buxApi.post('/tty/reassign', { ids, dryRun: true })).data.data,
  })
  const why = reason ?? data?.suggestedReason ?? ''
  const list = (data?.options || []).filter(o => !q.trim() || `${o.plateNumber} ${o.driverName || ''} ${o.vehicleModel || ''}`.toLowerCase().replace(/\s+/g, '').includes(q.toLowerCase().replace(/\s+/g, '')))
  const chosen = data?.options.find(o => o.id === pick)

  async function save(confirm = false) {
    setBusy(true)
    try {
      const r = await buxApi.post('/tty/reassign', { ids, vehicleId: pick, confirm, blockOld, blockReason: why })
      toast.success(r.data.message, { duration: 7000 })
      onDone(r.data.data.ids, openRetry)
    } catch (e: any) {
      const b = e?.response?.data
      if (e?.response?.status === 409 && b?.code === 'REASSIGN_WARN') setWarn(b.details || [])
      else toast.error(b?.errors?.length ? `${b.error}: ${b.errors.join('; ')}` : errMsg(e))
    } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Mashinani almashtirish" subtitle={`${ids.length} ta TTY — raqami va sanasi o'zgarmaydi, fayl yangi mashina bilan quriladi`}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Bekor</Button>
        <Button variant="primary" loading={busy} disabled={!chosen || chosen.blockers.length > 0 || (blockOld && why.trim().length < 3)} icon={<Truck className="w-4 h-4" />} onClick={() => save(false)}>
          {chosen ? `${chosen.plateNumber} ga o'tkazish` : 'Mashinani tanlang'}
        </Button>
      </>}>
      {isLoading || !data ? <Spinner /> : (
        <div className="space-y-3">
          {!!data.current.length && <p className="text-sm text-slate-600">Hozirgi: {data.current.map(c => c.plateNumber).join(', ')}</p>}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Raqam, haydovchi, model…" className="pl-9" />
          </div>
          <div className="max-h-[320px] overflow-y-auto space-y-1.5 pr-1">
            {list.map(o => {
              const bad = o.blockers.length > 0
              return (
                <button key={o.id} disabled={bad} onClick={() => setPick(o.id)}
                  className={cx('w-full text-left rounded-xl ring-1 px-3 py-2 transition-all', pick === o.id ? 'ring-2 ring-indigo-500 bg-indigo-50/60' : bad ? 'ring-slate-200 opacity-50 cursor-not-allowed' : 'ring-slate-200 hover:ring-slate-300')}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Plate value={o.plateNumber} small />
                    <span className="text-xs text-slate-500">{o.vehicleModel || '—'} · {o.driverName || 'haydovchi yo\'q'} · {tons(o.maxCapacity)} t</span>
                    {o.didoxSent > 0 ? <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200 ml-auto">Didox'da {o.didoxSent} ta o'tgan</Badge>
                      : <Badge className="bg-slate-100 text-slate-500 ring-slate-200 ml-auto">Didox'da hali o'tmagan</Badge>}
                  </div>
                  {[...o.blockers.map(t => ({ t, c: 'text-rose-600' })), ...o.warnings.map(t => ({ t, c: 'text-amber-700' }))].slice(0, 3).map((x, i) => <p key={i} className={cx('text-xs mt-1', x.c)}>{x.t}</p>)}
                </button>
              )
            })}
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 accent-indigo-600" checked={blockOld} onChange={e => setBlockOld(e.target.checked)} />
            <span>Eski mashinani Didox tuzatilguncha <b>taqsimotdan chetga olish</b> (keyingi fayllarga tushmaydi; mashina tuzatilib saqlanganda belgi o'zi olinadi)</span>
          </label>
          {blockOld && <Input value={why} onChange={e => setReason(e.target.value)} placeholder="Sabab — masalan, Didox: davlat raqam belgisi noto'g'ri" />}
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="accent-indigo-600" checked={openRetry} onChange={e => setOpenRetry(e.target.checked)} />
            <span>Keyin “Qayta yuborish fayli”ni ochish</span>
          </label>
        </div>
      )}
      <Modal open={!!warn} onClose={() => setWarn(null)} size="sm" title="Tekshiring"
        footer={<><Button variant="ghost" onClick={() => setWarn(null)}>Orqaga</Button><Button variant="primary" loading={busy} onClick={() => { setWarn(null); save(true) }}>Baribir o'tkazish</Button></>}>
        <ul className="text-sm text-slate-700 space-y-1">{warn?.map(w => <li key={w} className="px-3 py-1.5 rounded-lg bg-amber-50">{w}</li>)}</ul>
      </Modal>
    </Modal>
  )
}
