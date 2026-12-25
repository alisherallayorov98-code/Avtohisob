import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  FileText, UploadCloud, Plus, Search, Sparkles, CheckCircle2, Clock, MoreHorizontal, Pencil, Trash2, RotateCcw, Check,
  FileWarning, Copy, X, Loader2, ExternalLink, PenLine, AlertTriangle, ShieldCheck, Download, FileX, Scale,
} from 'lucide-react'
import buxApi, { errMsg, downloadFile, errorText } from '../lib/buxApi'
import { fmtDay, tons, money, PACKAGING } from '../lib/format'
import { Card, PageHeader, Button, Badge, Input, Segmented, Empty, Spinner, Modal, Confirm, cx } from '../ui/kit'
import { useBuxCan } from '../BuxApp'
import DispatchModal from './DispatchModal'
import InvoiceFormModal from './InvoiceFormModal'
import VoidTtyModal from './VoidTtyModal'
import DidoxCheckModal, { Result as DidoxResult } from './DidoxCheckModal'

interface Invoice {
  id: string; source: string; invoiceNumber: string; invoiceDate: string; buyerTin: string; buyerName: string
  contractNumber: string | null; contractDate: string | null; quantity: number; totalSum: number; written: boolean; writtenAt: string | null
  fileName: string | null; tripCount: number; groups: { packaging: string; quantity: number }[]; items: any[]; packaging: string | null
  didox?: 'problem' | 'waiting' | 'sent' | null
  ttyStatus?: 'full' | 'partial' | 'none' | null; ttyQty?: number | null; ttyNumbers?: string[] | null; ttyMatch?: string | null
  didoxDocStatus?: string | null; didoxDocStatusText?: string | null; ttyBlock?: string | null; ttyWarn?: string | null
  /** Didox'da bor, saytda reysi yo'q TTY raqamlari */
  didoxOnly?: string[]
  /** Tonnada o'lchanmaydigan tovar (taxta — m³): asl miqdor va kiritilgan og'irlik */
  needsTons?: boolean; nativeQty?: number; nativeUnit?: string; nativeTons?: number | null
}
const VOID_LABEL: Record<string, string> = { rejected: 'Didox: rad etilgan', cancelled: 'Didox: bekor qilingan' }
type Status = 'pending' | 'written' | 'problem' | 'notty' | 'partial' | 'void' | 'all'
const daysAgo = (d: string) => Math.max(0, Math.round((Date.now() - Date.parse(`${d}T00:00:00+05:00`)) / 86400_000))
interface ListRes { data: Invoice[]; total: number; summary: { pending: number; written: number; pendingTons: number; writtenTons: number; void?: number } }
interface FailedFile { fileName: string; reason: string; partial?: any; pdf?: string; foreign?: boolean }
interface UploadRes { added: any[]; pending: any[]; written: any[]; duplicates: number; failed: FailedFile[]; routed?: { company: string; added: number; old: number }[]; didox?: DidoxResult | null; didoxError?: string }

const DIDOX_INV = {
  sent: { label: "Didox'da bor", cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  waiting: { label: 'Didox tasdig\'i kutilmoqda', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  problem: { label: "Didox: muammo", cls: 'bg-rose-50 text-rose-700 ring-rose-200' },
}

export default function InvoicesPage() {
  const qc = useQueryClient()
  const can = useBuxCan()
  const manage = can('ettn.manage')
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<Status>(params.get('tty') === 'none' ? 'notty' : params.get('tty') === 'partial' ? 'partial' : (params.get('status') as any) || 'pending')
  const [didoxCheck, setDidoxCheck] = useState(false)
  const [didoxResult, setDidoxResult] = useState<DidoxResult | null>(null)
  const [q, setQ] = useState(params.get('q') || '')
  const [debounced, setDebounced] = useState(params.get('q') || '')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [dispatchIds, setDispatchIds] = useState<string[] | null>(null)
  const [form, setForm] = useState<{ invoice?: Invoice } | null>(null)
  const [uploading, setUploading] = useState<{ count: number } | null>(null)
  const [result, setResult] = useState<UploadRes | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [del, setDel] = useState<string[] | null>(null)
  const [phrase, setPhrase] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [uploaded, setUploaded] = useState('')
  const [allIds, setAllIds] = useState<string[] | null>(null) // "filtr bo'yicha hammasi" tanlangan
  const [highlight, setHighlight] = useState<string | null>(null) // yangi qo'lda kiritilgan faktura — ro'yxat tepasida
  /** Qo'lda saqlangan faktura ro'yxatda albatta ko'rinsin: Kutilmoqda, filtrlarsiz, tepada belgilangan */
  const showSaved = (inv: any) => {
    if (!inv?.id) return
    setStatus('pending'); setQ(''); setDebounced(''); setUploaded(''); setHighlight(inv.id)
    setTimeout(() => setHighlight(h => (h === inv.id ? null : h)), 15000)
  }
  const fileRef = useRef<HTMLInputElement>(null)
  const lastFiles = useRef<File[]>([])

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t) }, [q])
  useEffect(() => { if (params.get('upload') === '1') { setParams({}, { replace: true }); setTimeout(() => fileRef.current?.click(), 50) } }, []) // eslint-disable-line
  useEffect(() => { setSelected(new Set()); setAllIds(null) }, [status, debounced, uploaded])
  useEffect(() => { const close = () => setMenu(null); window.addEventListener('click', close); return () => window.removeEventListener('click', close) }, [])

  const { data, isLoading } = useQuery<ListRes>({
    queryKey: ['bux', 'invoices', status, debounced, uploaded],
    queryFn: async () => (await buxApi.get('/invoices', { params: {
      status: ['problem', 'notty', 'partial', 'void'].includes(status) ? 'all' : status,
      didox: status === 'problem' ? 'problem' : undefined,
      tty: status === 'notty' ? 'none' : status === 'partial' ? 'partial' : status === 'void' ? 'void' : undefined,
      q: debounced || undefined, uploaded: uploaded || undefined, limit: 500,
    } })).data,
  })
  const rows = useMemo(() => {
    const list = data?.data || []
    const h = highlight ? list.find(r => r.id === highlight) : undefined
    return h ? [h, ...list.filter(r => r.id !== highlight)] : list
  }, [data, highlight])
  const sel = useMemo(() => rows.filter(r => selected.has(r.id)), [rows, selected])
  const ready = useMemo(() => rows.filter(r => !r.written && !r.ttyBlock), [rows])
  const selTons = sel.reduce((s, r) => s + (r.needsTons ? 0 : r.quantity), 0)
  const [weigh, setWeigh] = useState<Invoice | null>(null)
  const noTons = rows.filter(r => !r.written && r.needsTons).length
  const noStatus = ready.filter(r => r.ttyWarn).length
  const [voidTty, setVoidTty] = useState<Invoice | null>(null)
  const allChecked = rows.length > 0 && rows.every(r => selected.has(r.id))

  async function upload(files: FileList | File[]) {
    const list = Array.from(files).filter(f => /\.(pdf|zip|xlsx|csv)$/i.test(f.name))
    if (!list.length) { toast.error('PDF, ZIP yoki Excel (xlsx, csv) fayl tanlang'); return }
    const fd = new FormData()
    list.forEach(f => fd.append('files', f))
    setUploading({ count: list.length })
    lastFiles.current = list
    try {
      const res = await buxApi.post('/invoices/upload', fd, { timeout: 600000 })
      const d: UploadRes = res.data.data
      // Faqat Didox arxivi/ro'yxati tashlangan bo'lsa — darhol solishtirish natijasi
      const pdfPart = d.added.length + d.pending.length + d.written.length + d.duplicates + d.failed.length + (d.routed?.length || 0) > 0
      if (pdfPart || !d.didox) setResult(d); else setDidoxResult(d.didox)
      qc.invalidateQueries({ queryKey: ['bux'] })
      if (d.added.length || d.didox?.invoices?.added) setStatus('pending')
    } catch (err) { toast.error(errMsg(err, 'Yuklashda xato')) } finally { setUploading(null); if (fileRef.current) fileRef.current.value = '' }
  }

  async function markWritten(ids: string[], written: boolean) {
    try {
      await buxApi.post('/invoices/written', { ids, written })
      toast.success(written ? 'TTN yozilgan deb belgilandi' : 'Qayta yozish uchun qaytarildi')
      setSelected(new Set()); qc.invalidateQueries({ queryKey: ['bux'] })
    } catch (err) { toast.error(errMsg(err)) }
  }

  const filterParams = () => ({
    status: ['problem', 'notty', 'partial', 'void'].includes(status) ? 'all' : status,
    didox: status === 'problem' ? 'problem' : undefined,
    tty: status === 'notty' ? 'none' : status === 'partial' ? 'partial' : status === 'void' ? 'void' : undefined,
    q: debounced || undefined, uploaded: uploaded || undefined,
  })
  async function selectAllFiltered() {
    try {
      const r = await buxApi.get('/invoices/ids', { params: filterParams() })
      setAllIds(r.data.data.ids)
      if (r.data.data.truncated) toast(`Birinchi ${r.data.data.ids.length} tasi tanlandi (bir martada 5000 tagacha)`)
    } catch (err) { toast.error(errMsg(err)) }
  }
  const clearSel = () => { setSelected(new Set()); setAllIds(null) }
  const needPhrase = (del?.length || 0) > 50
  async function doDelete() {
    setDeleting(true)
    try {
      const res = await buxApi.post('/invoices/delete', { ids: del, confirmPhrase: needPhrase ? phrase : undefined }, { timeout: 120000 })
      toast.success(res.data.message, { duration: res.data.data.blocked ? 8000 : 4000 })
      clearSel(); setDel(null); setPhrase(''); qc.invalidateQueries({ queryKey: ['bux'] })
    } catch (err) { toast.error(errMsg(err)) } finally { setDeleting(false) }
  }

  const toggle = (id: string) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  return (
    <div className="bux-rise"
      onDragOver={e => { if (manage && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true) } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragOver(false) }}
      onDrop={e => { e.preventDefault(); setDragOver(false); if (manage) upload(e.dataTransfer.files) }}>
      <PageHeader title="Hisob-fakturalar" icon={<FileText className="w-5 h-5" />}
        subtitle="Hamma faylni bir joyga tashlang — tizim o'zi ajratadi, keyin bitta tugma bilan ETTN"
        actions={manage && <>
          <Button icon={<ShieldCheck className="w-4 h-4" />} onClick={() => setDidoxCheck(true)} title="Didox arxivi: qaysi fakturaga TTY yozilmagan">Didox arxivi</Button>
          <Button icon={<Plus className="w-4 h-4" />} onClick={() => setForm({})}>Qo'lda kiritish</Button>
          <Button variant="primary" icon={<UploadCloud className="w-4 h-4" />} onClick={() => fileRef.current?.click()}>Fayl yuklash</Button>
        </>} />
      <input ref={fileRef} type="file" multiple accept=".pdf,.zip,.xlsx,.csv,application/pdf,application/zip" className="hidden" onChange={e => e.target.files && upload(e.target.files)} />

      {manage && (
        <button onClick={() => fileRef.current?.click()}
          className={cx('w-full mb-5 rounded-2xl border-2 border-dashed transition-all flex items-center justify-center gap-4 px-6',
            rows.length || status !== 'pending' ? 'py-4' : 'py-12',
            dragOver ? 'border-indigo-400 bg-indigo-50/80 scale-[1.005]' : 'border-slate-200 bg-white/60 hover:border-indigo-300 hover:bg-indigo-50/40')}>
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0"><UploadCloud className="w-5 h-5" /></div>
          <div className="text-left">
            <p className="text-sm font-medium text-slate-800">Fayllarni shu yerga tashlang yoki bosib tanlang</p>
            <p className="text-xs text-slate-500">PDF fakturalar, Didox arxivi (zip), fakturalar yoki TTY ro'yxati (Excel) — aralash bo'lsa ham bo'ladi</p>
          </div>
        </button>
      )}

      <Card>
        <div className="p-4 flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-3 border-b border-slate-100">
          <Segmented value={status} onChange={setStatus} options={[
            { value: 'pending', label: <span className="inline-flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Kutilmoqda <span className="text-xs text-slate-400 tabular-nums">{data?.summary.pending ?? ''}</span></span> },
            { value: 'written', label: <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" /> Yozilgan <span className="text-xs text-slate-400 tabular-nums">{data?.summary.written ?? ''}</span></span> },
            { value: 'problem', label: <span className="inline-flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 text-rose-500" /> Didox muammo</span> },
            { value: 'notty', label: <span className="inline-flex items-center gap-1.5"><FileX className="w-3.5 h-3.5 text-rose-500" /> TTY yozilmagan</span> },
            { value: 'partial', label: 'Qisman' },
            { value: 'void', label: <span className="inline-flex items-center gap-1.5">Rad / bekor {data?.summary.void ? <span className="text-xs text-slate-400 tabular-nums">{data.summary.void}</span> : null}</span> },
            { value: 'all', label: 'Hammasi' },
          ]} />
          <div className="flex items-center gap-2">
          <Input type="date" value={uploaded} onChange={e => setUploaded(e.target.value)} className="w-[150px]" title="Yuklangan kun — noto'g'ri yuklanganlarni ajratish uchun" />
          {uploaded && <Button size="sm" variant="ghost" icon={<X className="w-3.5 h-3.5" />} onClick={() => setUploaded('')}>Yuklangan kun</Button>}
          {(status === 'notty' || status === 'partial') && <Button size="sm" icon={<Download className="w-3.5 h-3.5" />}
            onClick={async () => { try { await downloadFile('/invoices/tty-export', 'TTY_qamrovi.xlsx', { tty: status === 'notty' ? 'none' : 'partial' }) } catch (e) { toast.error(await errorText(e)) } }}>Excel</Button>}
          <div className="relative md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Raqam, mijoz, STIR, shartnoma…" className="pl-9" />
          </div>
          </div>
        </div>
        {manage && status === 'pending' && rows.length > 0 && (
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {ready.length > 0
              ? <Button size="sm" variant="primary" icon={<Sparkles className="w-3.5 h-3.5" />} onClick={() => setDispatchIds(ready.slice(0, 500).map(r => r.id))}>Tayyor {ready.length} tasiga ETTN yaratish</Button>
              : <span className="text-slate-600">Hozircha TTY yozishga tayyor faktura yo'q.</span>}
            {noTons > 0 && <span className="text-rose-700">{noTons} tasida tovar tonnada emas — “Tonnani kiriting”ni bosing.</span>}
            {noStatus > 0 && <span className="text-slate-600">{noStatus} tasining Didox holati tekshirilmagan yoki eskirgan. TTY yozish mumkin, lekin bekor qilinganini bilish uchun Didox'dan fakturalar ro'yxatini (Excel) shu sahifaga tashlang.</span>}
          </div>
        )}
        {uploaded && <p className="px-4 py-2 text-xs text-indigo-700 bg-indigo-50/60 border-b border-indigo-100">Faqat {fmtDay(uploaded)} kuni saytga yuklangan fakturalar</p>}
        {manage && !allIds && allChecked && (data?.total || 0) > rows.length && (
          <p className="px-4 py-2 text-sm text-slate-700 bg-amber-50/70 border-b border-amber-100">
            Ekrandagi {rows.length} tasi tanlandi. <button className="font-medium text-indigo-600 hover:underline" onClick={selectAllFiltered}>Filtr bo'yicha hammasini tanlash ({data?.total} ta)</button>
          </p>
        )}
        {status === 'void' && <p className="px-4 py-2 text-xs text-slate-500 bg-slate-50/60 border-b border-slate-100">
          Didox fakturalar ro'yxatida rad etilgan yoki bekor qilingan fakturalar — ularga TTY yozilmaydi va “Kutilmoqda”da ko'rinmaydi. Holat har safar ro'yxat yuklanganda yangilanadi.
        </p>}
        {(status === 'notty' || status === 'partial') && <p className="px-4 py-2 text-xs text-slate-500 bg-slate-50/60 border-b border-slate-100">
          Didox arxivi bilan solishtirilgan: {status === 'notty' ? "Didox'da ham, saytda ham TTY yozilmagan fakturalar" : "TTY fakturaning bir qismiga yozilgan — qolgan miqdorga yozish kerak"}. Yangilash uchun “Didox arxivi”ni yuklang.
        </p>}

        {isLoading ? <Spinner /> : rows.length === 0 ? (
          <Empty icon={<FileText className="w-6 h-6" />}
            title={debounced ? 'Hech narsa topilmadi' : status === 'pending' ? "TTN kutayotgan faktura yo'q" : "Faktura yo'q"}
            text={status === 'pending' && !debounced ? 'Yangi hisob-faktura PDF fayllarini yuklang' : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="bux-table w-full text-sm min-w-[880px]">
              <thead>
                <tr>
                  {manage && <th className="w-10"><input type="checkbox" className="rounded accent-indigo-600" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(rows.map(r => r.id)))} /></th>}
                  <th>Faktura</th><th>Xaridor</th><th>Shartnoma</th><th>Yuk</th><th className="text-right">Miqdor</th><th>Holat</th><th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className={cx(selected.has(r.id) && '!bg-indigo-50/60', r.id === highlight && '!bg-emerald-50 ring-2 ring-inset ring-emerald-300', 'cursor-pointer')} onClick={() => manage && toggle(r.id)}>
                    {manage && <td onClick={e => e.stopPropagation()}><input type="checkbox" className="rounded accent-indigo-600" checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>}
                    <td>
                      <p className="font-medium text-slate-900">№ {r.invoiceNumber}</p>
                      <p className="text-xs text-slate-500">{fmtDay(r.invoiceDate)}{r.source === 'manual' ? (r.fileName ? " · qo'lda (PDF o'qilmagan)" : " · qo'lda") : r.source === 'import' ? ' · import' : r.source === 'elex' ? ' · ELEX' : r.source === 'didox' ? ' · Didox arxivi' : ''}</p>
                    </td>
                    <td className="max-w-[280px]">
                      <p className="text-slate-800 truncate">{r.buyerName || '—'}</p>
                      <p className="text-xs text-slate-500 tabular-nums">{r.buyerTin}</p>
                    </td>
                    <td className="text-slate-600">
                      {r.contractNumber ? <><p>{r.contractNumber}</p><p className="text-xs text-slate-500">{fmtDay(r.contractDate)}</p></> : <span className="text-rose-500 text-xs">kiritilmagan</span>}
                    </td>
                    <td><div className="flex flex-wrap gap-1">{r.groups.map(g => <Badge key={g.packaging} className={PACKAGING[g.packaging]?.cls}>{PACKAGING[g.packaging]?.short}</Badge>)}</div></td>
                    <td className="text-right">
                      {r.needsTons
                        ? <p className="font-semibold text-slate-900 tabular-nums">{tons(r.nativeQty)} {r.nativeUnit}</p>
                        : <p className="font-semibold text-slate-900 tabular-nums">{tons(r.quantity)} t</p>}
                      {!r.needsTons && !!r.nativeQty && <p className="text-xs text-slate-500 tabular-nums">{tons(r.nativeQty)} {r.nativeUnit}</p>}
                      {r.needsTons && (manage && !r.tripCount
                        ? <button onClick={e => { e.stopPropagation(); setWeigh(r) }} className="mt-1 text-xs font-medium text-rose-700 underline underline-offset-2 hover:text-rose-800">Tonnani kiriting</button>
                        : <p className="text-xs text-rose-700">tonna kiritilmagan</p>)}
                      {r.totalSum > 0 && <p className="text-xs text-slate-500 tabular-nums">{money(r.totalSum)} so'm</p>}
                    </td>
                    <td>
                      {r.written
                        ? <div className="space-y-1">
                            <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200"><Check className="w-3 h-3" /> Yozildi{r.tripCount ? ` · ${r.tripCount} reys` : ''}</Badge>
                            {r.didox && <div><Badge className={DIDOX_INV[r.didox].cls}>{DIDOX_INV[r.didox].label}</Badge></div>}
                            {!r.tripCount && r.ttyStatus === 'full' && <div title={(r.ttyNumbers || []).join(', ')}><Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200">Didox'da TTY yozilgan</Badge></div>}
                            {r.ttyStatus === 'partial' && <div title={(r.ttyNumbers || []).join(', ')}><Badge className="bg-amber-50 text-amber-700 ring-amber-200">TTY qisman: {tons(r.ttyQty || 0)} / {tons(r.quantity)}</Badge></div>}
                          </div>
                        : r.didoxDocStatus && VOID_LABEL[r.didoxDocStatus]
                        ? <Badge className="bg-slate-100 text-slate-600 ring-slate-300" ><FileX className="w-3 h-3" /> {VOID_LABEL[r.didoxDocStatus]} · TTY kerak emas</Badge>
                        : <div className="space-y-1">
                            <Badge className="bg-amber-50 text-amber-700 ring-amber-200"><Clock className="w-3 h-3" /> Kutilmoqda</Badge>
                            {r.ttyBlock && <p className="text-[11px] text-rose-700 max-w-[220px]">{r.ttyBlock}</p>}
                            {r.ttyWarn && <p className="text-[11px] text-slate-500 max-w-[220px]">{r.ttyWarn.split(' — ')[0]}</p>}
                            {r.ttyStatus === 'none' && <div><Badge className={cx(daysAgo(r.invoiceDate) >= 3 ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-slate-100 text-slate-600 ring-slate-200')}>Didox: TTY yo'q · {daysAgo(r.invoiceDate)} kun</Badge></div>}
                            {r.ttyStatus === 'partial' && <div title={(r.ttyNumbers || []).join(', ')}><Badge className="bg-amber-50 text-amber-700 ring-amber-200">Didox'da qisman: {tons(r.ttyQty || 0)} / {tons(r.quantity)}</Badge></div>}
                          </div>}
                    </td>
                    <td onClick={e => e.stopPropagation()} className="relative">
                      {manage && (
                        <button onClick={e => { e.stopPropagation(); setMenu(menu === r.id ? null : r.id) }} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><MoreHorizontal className="w-4 h-4" /></button>
                      )}
                      {menu === r.id && (
                        <div className="absolute right-3 top-10 z-20 w-56 bg-white rounded-xl shadow-xl ring-1 ring-slate-200 py-1.5 bux-pop" onClick={e => e.stopPropagation()}>
                          <MenuItem icon={<Sparkles className="w-4 h-4" />} onClick={() => { setMenu(null); setDispatchIds([r.id]) }}>ETTN yaratish</MenuItem>
                          <MenuItem icon={<Pencil className="w-4 h-4" />} onClick={() => { setMenu(null); setForm({ invoice: r }) }}>Tahrirlash</MenuItem>
                          {!!r.nativeQty && !r.tripCount && <MenuItem icon={<Scale className="w-4 h-4" />} onClick={() => { setMenu(null); setWeigh(r) }}>Tonnani kiritish</MenuItem>}
                          {r.written
                            ? <MenuItem icon={<RotateCcw className="w-4 h-4" />} onClick={() => { setMenu(null); markWritten([r.id], false) }}>Qayta yozishga qaytarish</MenuItem>
                            : <MenuItem icon={<Check className="w-4 h-4" />} onClick={() => { setMenu(null); markWritten([r.id], true) }}>Yozilgan deb belgilash</MenuItem>}
                          {!!r.didoxOnly?.length && <MenuItem icon={<FileX className="w-4 h-4" />} onClick={() => { setMenu(null); setVoidTty(r) }}>Didox'dagi TTY bekor qilingan</MenuItem>}
                          {!r.tripCount && <MenuItem danger icon={<Trash2 className="w-4 h-4" />} onClick={() => { setMenu(null); setDel([r.id]) }}>O'chirish</MenuItem>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {allIds && allIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 md:left-[calc(50%+128px)] -translate-x-1/2 z-30 bux-pop">
          <div className="flex items-center gap-3 pl-5 pr-2 py-2 rounded-2xl bg-slate-900 text-white shadow-2xl shadow-slate-900/30 ring-1 ring-white/10">
            <span className="text-sm whitespace-nowrap"><b className="tabular-nums">{allIds.length}</b> ta — filtr bo'yicha hammasi</span>
            <button onClick={clearSel} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><X className="w-4 h-4" /></button>
            <div className="w-px h-6 bg-white/15" />
            <Button size="sm" className="bg-white/10 text-rose-200 ring-white/15 hover:bg-rose-500/20 shadow-none" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setDel(allIds)}>O'chirish</Button>
          </div>
        </div>
      )}
      {!allIds && sel.length > 0 && (
        <div className="fixed bottom-6 left-1/2 md:left-[calc(50%+128px)] -translate-x-1/2 z-30 bux-pop">
          <div className="flex items-center gap-3 pl-5 pr-2 py-2 rounded-2xl bg-slate-900 text-white shadow-2xl shadow-slate-900/30 ring-1 ring-white/10">
            <span className="text-sm whitespace-nowrap"><b className="tabular-nums">{sel.length}</b> ta · <b className="tabular-nums">{tons(selTons)}</b> t</span>
            <button onClick={clearSel} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><X className="w-4 h-4" /></button>
            <div className="w-px h-6 bg-white/15" />
            {sel.some(r => !r.written) && <Button size="sm" className="bg-white/10 text-white ring-white/15 hover:bg-white/20 shadow-none" onClick={() => markWritten(sel.map(r => r.id), true)}>Yozilgan deb belgilash</Button>}
            {sel.some(r => !r.tripCount) && <Button size="sm" className="bg-white/10 text-rose-200 ring-white/15 hover:bg-rose-500/20 shadow-none" icon={<Trash2 className="w-3.5 h-3.5" />}
              title={sel.some(r => r.tripCount) ? "TTY yaratilgan fakturalar o'chirilmaydi" : undefined}
              onClick={() => setDel(sel.filter(r => !r.tripCount).map(r => r.id))}>O'chirish{sel.some(r => r.tripCount) ? ` (${sel.filter(r => !r.tripCount).length} / ${sel.length})` : ''}</Button>}
            <Button variant="primary" icon={<Sparkles className="w-4 h-4" />} onClick={() => setDispatchIds(sel.map(r => r.id))}>ETTN yaratish</Button>
          </div>
        </div>
      )}

      {uploading && (
        <Modal open onClose={() => {}} size="sm" title="Fayllar o'qilmoqda…">
          <div className="flex flex-col items-center py-6 text-center">
            <Loader2 className="w-10 h-10 text-indigo-500 animate-spin mb-4" />
            <p className="text-sm text-slate-600">{uploading.count} ta fayl yuborildi. Hisob-fakturalar o'qilib, takrorlar tekshirilmoqda…</p>
          </div>
        </Modal>
      )}
      {result && <UploadResult r={result} files={lastFiles.current} onClose={() => { const d = result.didox; setResult(null); if (d) setDidoxResult(d) }} onUndo={ids => { setResult(null); setDel(ids) }} onManualSaved={showSaved} />}
      {dispatchIds && <DispatchModal invoiceIds={dispatchIds} onClose={() => { setDispatchIds(null); setSelected(new Set()) }} />}
      {weigh && <TonsModal inv={weigh} onClose={() => setWeigh(null)} />}
      {voidTty && <VoidTtyModal inv={{ ...voidTty, didoxOnly: voidTty.didoxOnly || [] }} onClose={() => setVoidTty(null)} />}
      {didoxCheck && <DidoxCheckModal onClose={() => setDidoxCheck(false)} />}
      {didoxResult && <DidoxCheckModal initial={didoxResult} onClose={() => setDidoxResult(null)} />}
      {form && <InvoiceFormModal invoice={form.invoice} onClose={() => setForm(null)} onSaved={inv => { if (!form.invoice) showSaved(inv) }} />}
      <Modal open={!!del} onClose={() => { setDel(null); setPhrase('') }} size="sm" title="Fakturalarni o'chirish"
        footer={<>
          <Button variant="ghost" onClick={() => { setDel(null); setPhrase('') }}>Bekor qilish</Button>
          <Button variant="danger" loading={deleting} disabled={needPhrase && phrase.trim().toUpperCase() !== "O'CHIRISH"} onClick={doDelete}>O'chirish ({del?.length})</Button>
        </>}>
        <div className="text-sm text-slate-600 space-y-3">
          <p><b>{del?.length}</b> ta faktura o'chiriladi. Saytda TTY yaratilgan fakturalar o'chirilmaydi (avval TTY nazoratida TTY'ni bekor qiling). Kim o'chirgani jurnalga yoziladi.</p>
          {(() => {
            const known = (data?.data || []).filter(r => del?.includes(r.id))
            if (!known.length) return null
            const manualN = known.filter(r => r.source === 'manual').length
            return <>
              {manualN > 0 && <p className="text-amber-700 bg-amber-50 ring-1 ring-amber-200 rounded-lg px-3 py-2">Diqqat: {manualN} tasi <b>qo'lda kiritilgan</b> — o'chirilsa qayta kiritishga to'g'ri keladi.</p>}
              <ul className="max-h-48 overflow-y-auto rounded-lg ring-1 ring-slate-200 divide-y divide-slate-100">
                {known.slice(0, 40).map(r => (
                  <li key={r.id} className={cx('px-3 py-1.5 flex justify-between gap-3', r.source === 'manual' && 'bg-amber-50/60')}>
                    <span className="truncate">№ {r.invoiceNumber} · {fmtDay(r.invoiceDate)} · {r.buyerName}</span>
                    <span className="shrink-0 text-xs text-slate-500">{r.source === 'manual' ? "qo'lda" : `${tons(r.quantity)} t`}</span>
                  </li>
                ))}
              </ul>
              {(del?.length || 0) > known.slice(0, 40).length && <p className="text-xs text-slate-500">… va yana {(del?.length || 0) - known.slice(0, 40).length} ta</p>}
            </>
          })()}
          {needPhrase && <>
            <p className="text-rose-700">Ko'p faktura o'chirilmoqda — tasdiqlash uchun <b>O'CHIRISH</b> deb yozing:</p>
            <Input value={phrase} onChange={e => setPhrase(e.target.value)} placeholder="O'CHIRISH" autoFocus />
          </>}
        </div>
      </Modal>
    </div>
  )
}

/** Tonnada o'lchanmaydigan tovar (taxta — m³) og'irligi: mashina sig'imi va TTY'dagi vazn shundan */
function TonsModal({ inv, onClose }: { inv: Invoice; onClose: () => void }) {
  const qc = useQueryClient()
  const [v, setV] = useState(inv.nativeTons ? String(inv.nativeTons) : '')
  const [saving, setSaving] = useState(false)
  const n = Number(v.replace(',', '.'))
  async function save() {
    if (!(n > 0)) { toast.error("Og'irlikni tonnada kiriting"); return }
    setSaving(true)
    try {
      await buxApi.patch(`/invoices/${inv.id}/tons`, { tons: n })
      toast.success(`Faktura № ${inv.invoiceNumber}: ${tons(n)} t`)
      qc.invalidateQueries({ queryKey: ['bux'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Tonnani kiriting" subtitle={`Faktura № ${inv.invoiceNumber}`}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} onClick={save}>Saqlash</Button></>}>
      <form className="space-y-3 text-sm text-slate-600" onSubmit={e => { e.preventDefault(); save() }}>
        <p>Fakturada <b className="text-slate-900">{tons(inv.nativeQty)} {inv.nativeUnit}</b> yozilgan. Shu tovarning hammasi necha tonna?</p>
        <Input value={v} onChange={e => setV(e.target.value)} inputMode="decimal" placeholder="masalan, 24.5" autoFocus />
        <p className="text-xs text-slate-500">Tovar bir necha qator bo'lsa, og'irlik miqdoriga qarab bo'linadi. TTY'da miqdor {inv.nativeUnit} bo'lib qoladi, vazni tonnada yoziladi.</p>
      </form>
    </Modal>
  )
}

function MenuItem({ icon, children, onClick, danger }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cx('w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-left', danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50')}>
      <span className={danger ? '' : 'text-slate-400'}>{icon}</span>{children}
    </button>
  )
}

/** O'qilmagan PDF'ni yangi oynada ochish: server qaytargan nusxa yoki (to'g'ridan-to'g'ri yuklangan bo'lsa) foydalanuvchi fayli */
function openFailedPdf(f: FailedFile, files: File[]) {
  let blob: Blob | null = null
  if (f.pdf) {
    const bin = atob(f.pdf)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    blob = new Blob([bytes], { type: 'application/pdf' })
  } else {
    const local = files.find(x => x.name === f.fileName)
    if (local) blob = local
  }
  if (!blob) { toast.error("Bu fayl ZIP ichida va juda katta — ZIP'dan o'zingiz oching"); return }
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function UploadResult({ r: base, files, onClose, onUndo, onManualSaved }: { r: UploadRes; files: File[]; onClose: () => void; onUndo: (ids: string[]) => void; onManualSaved: (inv: any) => void }) {
  // Qo'lda kiritilganlar shu yuklashning "yangi fakturalari"ga qo'shiladi (hisob, ro'yxat, bekor qilish)
  const [extra, setExtra] = useState<any[]>([])
  const r = { ...base, added: [...base.added, ...extra] }
  const old = [...r.pending.map(x => ({ ...x, st: 'pending' })), ...r.written.map(x => ({ ...x, st: 'written' }))]
  const [manual, setManual] = useState<FailedFile | null>(null)
  const [done, setDone] = useState<Set<string>>(new Set())
  const canOpen = (f: FailedFile) => Boolean(f.pdf) || files.some(x => x.name === f.fileName)
  return (
    <Modal open onClose={onClose} size="lg" title="Yuklash natijasi" footer={<>
      {r.added.length > 0 && <Button variant="ghost" className="text-rose-600 hover:bg-rose-50 mr-auto" icon={<Trash2 className="w-4 h-4" />} onClick={() => onUndo(r.added.map((a: any) => a.id))}>Bu yuklashni bekor qilish ({r.added.length})</Button>}
      <Button variant="primary" onClick={onClose}>{r.didox ? 'Didox natijasini ko\'rish' : 'Tayyor'}</Button>
    </>}>
      {r.routed?.map(x => <p key={x.company} className="mb-3 text-sm text-indigo-800 bg-indigo-50 ring-1 ring-indigo-100 rounded-xl px-3 py-2"><b>{x.company}</b> korxonasiga o'tkazildi: {x.added} ta yangi{x.old ? `, ${x.old} tasi avvaldan bor` : ''}</p>)}
      {r.didoxError && <p className="mb-3 text-sm text-amber-800 bg-amber-50 ring-1 ring-amber-200 rounded-xl px-3 py-2">Didox fayli: {r.didoxError}</p>}
      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="rounded-2xl bg-emerald-50 ring-1 ring-emerald-100 p-4"><p className="text-2xl font-semibold text-emerald-700 tabular-nums">{r.added.length}</p><p className="text-xs text-emerald-700/80 mt-1">yangi qo'shildi</p></div>
        <div className="rounded-2xl bg-slate-50 ring-1 ring-slate-200 p-4"><p className="text-2xl font-semibold text-slate-700 tabular-nums">{old.length + r.duplicates}</p><p className="text-xs text-slate-500 mt-1">avval yuklangan / takror</p></div>
        <div className={cx('rounded-2xl ring-1 p-4', r.failed.length ? 'bg-rose-50 ring-rose-100' : 'bg-slate-50 ring-slate-200')}><p className={cx('text-2xl font-semibold tabular-nums', r.failed.length ? 'text-rose-700' : 'text-slate-400')}>{r.failed.length - done.size}</p><p className="text-xs text-slate-500 mt-1">o'qilmadi</p></div>
      </div>

      {r.failed.length > 0 && (
        <div className="mb-5">
          <p className="text-sm font-medium text-slate-800 flex items-center gap-2 mb-1"><FileWarning className="w-4 h-4 text-rose-500" />O'qilmagan fayllar <span className="text-slate-400">({r.failed.length})</span></p>
          <p className="text-xs text-slate-500 mb-2">Fayl nomini bosing — PDF yangi oynada ochiladi. Kerak bo'lsa “Qo'lda kiritish” bilan qo'shing.</p>
          <div className="rounded-xl ring-1 ring-rose-200 divide-y divide-rose-100 max-h-72 overflow-y-auto bux-scroll">
            {r.failed.map((f, i) => {
              const isDone = done.has(f.fileName)
              return (
                <div key={i} className={cx('flex items-center gap-3 px-3 py-2.5 text-sm', isDone ? 'bg-emerald-50/50' : 'hover:bg-rose-50/40')}>
                  <button onClick={() => openFailedPdf(f, files)} disabled={!canOpen(f)} title={canOpen(f) ? "PDF'ni ochish" : undefined}
                    className="min-w-0 flex-1 text-left group disabled:cursor-default">
                    <p className={cx('font-medium truncate', canOpen(f) ? 'text-indigo-700 group-hover:underline' : 'text-slate-800')}>
                      {canOpen(f) && <ExternalLink className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />}{f.fileName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {f.reason}{f.partial?.invoiceNumber ? ` · № ${f.partial.invoiceNumber}` : ''}{f.partial?.buyerName ? ` · ${f.partial.buyerName}` : ''}
                    </p>
                  </button>
                  {isDone
                    ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 shrink-0"><CheckCircle2 className="w-4 h-4" /> Qo'shildi</span>
                    : !f.foreign && <Button size="sm" icon={<PenLine className="w-3.5 h-3.5" />} onClick={() => setManual(f)}>Qo'lda kiritish</Button>}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {r.added.length > 0 && <Section title="Yangi fakturalar" icon={<CheckCircle2 className="w-4 h-4 text-emerald-500" />} rows={r.added.map(a => ({ k: a.id, a: `№ ${a.invoiceNumber} · ${fmtDay(a.invoiceDate)}`, b: a.buyerName, c: `${tons(a.quantity)} t` }))} />}
      {old.length > 0 && <Section title="Avval yuklangan" icon={<Copy className="w-4 h-4 text-slate-400" />} rows={old.map((a, i) => ({ k: String(i), a: `№ ${a.invoiceNumber} · ${fmtDay(a.invoiceDate)}`, b: a.buyerName, c: a.st === 'written' ? 'TTN yozilgan' : 'kutilmoqda' }))} />}

      {manual && (
        <InvoiceFormModal
          prefill={{ ...(manual.partial || {}), fileName: manual.fileName, items: (manual.partial?.items || []).map((it: any) => ({ ...it, packaging: it.packaging === 'unknown' ? null : it.packaging })) }}
          onOpenPdf={canOpen(manual) ? () => openFailedPdf(manual, files) : undefined}
          onSaved={inv => {
            setDone(d => new Set(d).add(manual.fileName))
            if (inv?.id) { setExtra(x => [...x, { id: inv.id, invoiceNumber: inv.invoiceNumber, invoiceDate: inv.invoiceDate, buyerName: inv.buyerName, quantity: inv.quantity }]); onManualSaved(inv) }
          }}
          onClose={() => setManual(null)} />
      )}
    </Modal>
  )
}

function Section({ title, icon, rows }: { title: string; icon: React.ReactNode; rows: { k: string; a: string; b: string; c: string }[] }) {
  return (
    <div className="mb-4">
      <p className="text-sm font-medium text-slate-800 flex items-center gap-2 mb-2">{icon}{title} <span className="text-slate-400">({rows.length})</span></p>
      <div className="rounded-xl ring-1 ring-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto bux-scroll">
        {rows.map(r => (
          <div key={r.k} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="font-medium text-slate-800 shrink-0">{r.a}</span>
            <span className="text-slate-500 truncate flex-1">{r.b}</span>
            <span className="text-slate-600 tabular-nums shrink-0">{r.c}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
