import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import { Upload, RefreshCw, CheckCircle2, XCircle, AlertTriangle, FileSpreadsheet, ShieldCheck, FileText } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { RetryDialog } from './TtyPage'
import { fmtDay, tons } from '../lib/format'
import { Modal, Button, Badge, Plate, cx } from '../ui/kit'

interface TripView { id: string; ttnNumber: string; date: string; buyerName: string; buyerTin: string; plateNumber: string; quantity: number }
interface RowView { row: number; number: string; reason?: string }
export interface Result {
  total: number
  counts: { sent: number; missing: number; draft: number; rejected: number; waiting: number; foreign: number; suspect: number; duplicates: number }
  coverage: { from: string; to: string } | null
  reportErrors?: { ttnNumber: string; text: string }[]; newlySent: number
  missing: TripView[]; draft: TripView[]; rejected: TripView[]
  suspect: RowView[]; foreign: RowView[]; duplicates: string[]; warnings: string[]; fileRows: number; archiveDocs?: number; skippedDocs?: number
  /** Butun tashkilot rejimi: reyslar solishtirilmagan bo'lsa false (masalan, arxivda faqat fakturalar) */
  tty?: boolean; ttyError?: string
  invoices?: InvoiceTtyResult | null
}
interface InvRow { id: string; invoiceNumber: string; invoiceDate: string; buyerName: string; buyerTin: string; quantity: number; ttyQty: number; numbers: string[]; days: number }
/** Yuklash hisoboti: har faktura bitta qator */
export interface DocResult { file: string; invoiceNumber?: string; invoiceDate?: string; buyerName?: string; reason: string; outcome: 'added' | 'exists' | 'rejected'; place?: 'pending' | 'written' | 'void'; needsTons?: boolean }
export interface InvoiceTtyResult {
  results?: DocResult[]
  facturas: number; added: number; notOurs: number; waybills: number; foreign: number; autoWritten?: number
  period: { from: string; to: string } | null
  counts: { full: number; partial: number; none: number }
  none: InvRow[]; partial: InvRow[]; orphans: { no: string; date: string; buyerTin: string; plate: string; qty: number }[]
  docStatus?: { stale?: boolean; rows: number; matched: number; unknown: number; byStatus: Record<string, number>; voidedWithTty: number
    voided: { id: string; invoiceNumber: string; invoiceDate: string; buyerName: string; quantity: number; status: string; hasSiteTty: boolean }[] } | null
}

type Tab = 'missing' | 'other' | 'ignored'

/**
 * Didox bilan solishtirish: Didox'dan yuklab olingan "yuborilgan TTY" ro'yxati shu fayl reyslari bilan solishtiriladi.
 * Begona (boshqa korxona / bu faylda yo'q raqam) va shubhali (raqam mos, sana yoki xaridor boshqa) qatorlar hech narsaga ta'sir qilmaydi.
 */
export default function DidoxCheckModal({ batch, initial, onClose }: { batch?: { id: string; fileName: string; tripCount: number }; /** Umumiy yuklashdan kelgan tayyor natija */ initial?: Result; onClose: () => void }) {
  const qc = useQueryClient()
  const nav = useNavigate()
  const [retry, setRetry] = useState<string[] | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Result | null>(initial || null)
  const [tab, setTab] = useState<Tab>('missing')

  async function upload(files: FileList | null) {
    if (!files?.length) return
    const fd = new FormData()
    for (const f of Array.from(files)) fd.append('files', f)
    setBusy(true)
    try {
      const r = await buxApi.post(batch ? `/ettn/batches/${batch.id}/didox-check` : '/tty/didox-check', fd, { timeout: 300000 })
      const d: Result = r.data.data
      setRes(d)
      if (d.counts) setTab(d.counts.missing ? 'missing' : d.counts.draft + d.counts.rejected ? 'other' : 'ignored')
      qc.invalidateQueries({ queryKey: ['bux'] })
    } catch (err: any) {
      toast.error(err?.response?.status === 413 ? 'Fayl juda katta (50 MB dan oshiq) — arxivni bir necha qismga bo\'lib yuklang' : errMsg(err))
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }


  const c = res?.counts
  const hasTty = !!res && res.tty !== false && !!c
  return (
    <Modal open onClose={onClose} size="xl" title="Didox bilan solishtirish" subtitle={batch ? batch.fileName : "Barcha fayllar — qaysi faylga tegishliligini sayt o'zi topadi"}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Yopish</Button>
        <Button icon={<Upload className="w-4 h-4" />} loading={busy} onClick={() => fileRef.current?.click()}>{res ? 'Yana fayl yuklash' : 'Didox arxivi / ro\'yxatini yuklash'}</Button>
        {res?.invoices && (res.invoices.counts.none + res.invoices.counts.partial > 0) && <Button icon={<FileText className="w-4 h-4" />} onClick={() => { onClose(); nav(`/bux/ettn/fakturalar?tty=${res.invoices!.counts.none ? 'none' : 'partial'}`) }}>Fakturalarda ochish</Button>}
        {hasTty && <Button icon={<ShieldCheck className="w-4 h-4" />} onClick={() => { onClose(); nav(`/bux/ettn/tty?group=problem${batch ? `&batch=${batch.id}` : ''}`) }}>TTY nazoratida ochish</Button>}
        {!!c?.missing && <Button variant="primary" icon={<RefreshCw className="w-4 h-4" />} onClick={() => setRetry(res!.missing.map(m => m.id))}>O'tmaganlarni qayta yuborish ({c.missing})</Button>}
      </>}>
      <input ref={fileRef} type="file" multiple accept=".zip,.xlsx,.csv,application/zip" className="hidden" onChange={e => upload(e.target.files)} />

      {!res ? (
        <div className="text-sm text-slate-600 space-y-3">
          <p>Didox'dan yuklab olingan <b>hujjatlar arxivini (zip)</b> yoki yuborilgan TTY'lar ro'yxatini (Excel — xlsx/csv) shu yerga yuklang. Bir nechta fayl bo'lsa, hammasini birdan tanlang.</p>
          <ul className="list-disc pl-5 space-y-1 text-slate-500">
            <li>{batch ? <>Shu fayldagi <b>{batch.tripCount}</b> ta TTY</> : <>Barcha fayllardagi TTY'lar</>} raqami, sanasi va xaridor STIR'i bo'yicha solishtiriladi.</li>
            <li>Arxiv qamragan kunlardagi topilmagan TTY — <b>o'tmay qolgan</b>; boshqa kunlardagilar “tasdiq kutilmoqda”ligicha qoladi.</li>
            {batch ? <li>Arxivdagi hisob-faktura va boshqa hujjatlar o'tkazib yuboriladi — faqat TTY'lar olinadi.</li>
              : <>
                <li>Arxivda <b>hisob-fakturalar</b> ham bo'lsa — har fakturaga TTY yozilganmi, qismanmi yoki umuman yozilmaganmi aniqlanadi; saytda yo'q faktura avtomatik qo'shiladi.</li>
                <li>Didox'ning <b>fakturalar ro'yxatini (Excel)</b> ham birga tanlang — <b>rad etilgan va bekor qilingan</b> fakturalar ajratiladi, ularga TTY talab qilinmaydi.</li>
              </>}
            <li>Didox faylni <b>xatolar bilan qaytargan</b> bo'lsa, o'sha Excel'ni ham yuklang — xato matni har TTY yoniga o'zi yoziladi.</li>
            <li>Boshqa korxonaning, eski yoki Didox'ning o'zida yaratilgan TTY'lar <b>hisobga olinmaydi</b> — alohida ko'rsatiladi.</li>
            <li>Natija saqlanadi: keyin yana ro'yxat yuklasangiz, ustiga qo'shiladi. Hech narsa o'chirilmaydi.</li>
            <li>O'tmay qolganlar uchun — asl fayldagi <b>aynan o'sha</b> qatorlardan yangi Excel (raqamlar o'zgarmaydi).</li>
          </ul>
          <button onClick={() => fileRef.current?.click()} disabled={busy}
            className="w-full mt-2 border-2 border-dashed border-slate-200 hover:border-indigo-300 rounded-2xl py-10 flex flex-col items-center gap-2 text-slate-500 hover:text-indigo-600 transition-colors">
            <FileSpreadsheet className="w-8 h-8" /><span className="font-medium">{busy ? 'Solishtirilmoqda…' : "Didox arxivi (zip) yoki ro'yxatini tanlang"}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {res.invoices && <InvoiceSummary r={res.invoices} />}
          {!hasTty && res.ttyError && !(res.invoices?.docStatus && !res.invoices.facturas && !res.invoices.waybills) && <p className="text-sm text-slate-500 bg-slate-50 ring-1 ring-slate-200 rounded-xl px-3 py-2">Saytdagi TTY'lar: {res.ttyError}</p>}
          {hasTty && <>
          {res.invoices && <p className="text-sm font-semibold text-slate-800 pt-2">Saytda yaratilgan TTY'lar</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Box tone="slate" label="Tekshirilgan TTY" value={res.total} hint={res.coverage ? `${fmtDay(res.coverage.from)} — ${fmtDay(res.coverage.to)}` : batch ? 'shu faylda' : ''} />
            <Box tone="emerald" label="Didox'da bor" value={c!.sent} hint={res.newlySent ? `+${res.newlySent} shu yuklashda` : undefined} />
            <Box tone={c!.missing ? 'rose' : 'emerald'} label="O'tmay qolgan" value={c!.missing} hint={c!.missing ? "Didox'da qidirib ko'ring" : 'hammasi o\'tgan'} />
            <Box tone="amber" label="Qoralama / rad" value={c!.draft + c!.rejected} hint={c!.waiting ? `+ ${c!.waiting} ta arxiv davridan tashqarida` : "Didox'da tekshiring"} />
          </div>
          <p className={cx('text-sm rounded-xl px-3 py-2 ring-1', c!.sent + c!.missing + c!.draft + c!.rejected + c!.waiting === res.total ? 'bg-slate-50 ring-slate-200 text-slate-600' : 'bg-rose-50 ring-rose-200 text-rose-700')}>
            Tekshiruv: {c!.sent} yuborilgan + {c!.missing} o'tmagan + {c!.draft + c!.rejected} qoralama/rad{c!.waiting ? ` + ${c!.waiting} kutilmoqda` : ''} = <b>{c!.sent + c!.missing + c!.draft + c!.rejected + c!.waiting}</b> / {res.total} TTY.
            {res.archiveDocs ? <>Arxivda {res.archiveDocs} ta TTY{res.skippedDocs ? ` (+${res.skippedDocs} ta boshqa hujjat o'tkazildi)` : ''}; </> : <>Ro'yxatda {res.fileRows} qator; </>}
            {c!.foreign} ta begona va {c!.suspect} ta shubhali hisobga olinmadi.
          </p>
          {!!res.reportErrors?.length && (
            <div className="rounded-xl bg-rose-50 ring-1 ring-rose-200 p-3 text-sm text-rose-800">
              <p className="font-medium">Didox {res.reportErrors.length} ta TTY'ni qabul qilmagan, sababi:</p>
              <ul className="mt-1 space-y-1 max-h-56 overflow-y-auto">{res.reportErrors.map(e => <li key={e.ttnNumber}><b>{e.ttnNumber}</b> — {e.text}</li>)}</ul>
            </div>
          )}
          {!!c!.missing && <p className="text-sm text-amber-800 bg-amber-50 ring-1 ring-amber-200 rounded-xl px-3 py-2">{res.archiveDocs ? `Arxivda ${res.archiveDocs} ta TTY bor. ` : ''}Topilmagani yuborilmagan degani emas: yuklangan fayl to'liq bo'lmasligi mumkin. Qayta yuborishdan oldin raqamni Didox'da qidiring, aks holda ikki marta ketadi.</p>}
          {[...res.warnings].map(w => <p key={w} className="text-sm text-amber-700 bg-amber-50 ring-1 ring-amber-200 rounded-xl px-3 py-2 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{w}</p>)}
          {!!res.duplicates.length && <p className="text-xs text-amber-700">Takror uchragan: {res.duplicates.join(', ')}</p>}

          <div className="flex gap-1 border-b border-slate-100">
            {([['missing', `O'tmay qolgan (${c!.missing})`], ['other', `Qoralama / rad (${c!.draft + c!.rejected})`], ['ignored', `Begona / shubhali (${c!.foreign + c!.suspect})`]] as [Tab, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={cx('px-3 py-2 text-sm font-medium border-b-2 -mb-px', tab === k ? 'border-indigo-500 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>{l}</button>
            ))}
          </div>

          {tab === 'missing' && (res.missing.length ? <Trips list={res.missing} /> :
            <p className="text-sm text-emerald-700 flex items-center gap-2 py-4"><CheckCircle2 className="w-4 h-4" />Barcha TTY Didox'da bor.</p>)}
          {tab === 'other' && (res.draft.length + res.rejected.length ? <>
            {!!res.draft.length && <><p className="text-sm text-slate-600">Didox'da <b>qoralama</b> bo'lib turibdi — Didox'ning o'zida yuboring (qayta yuklamang, aks holda ikki marta bo'ladi):</p><Trips list={res.draft} /></>}
            {!!res.rejected.length && <><p className="text-sm text-slate-600 mt-3">Xaridor <b>rad etgan</b> yoki bekor qilingan — sababini aniqlab, qaror qiling:</p><Trips list={res.rejected} /></>}
          </> : <p className="text-sm text-slate-500 py-4">Qoralama yoki rad etilgan TTY yo'q.</p>)}
          {tab === 'ignored' && (res.foreign.length + res.suspect.length ? (
            <div className="overflow-x-auto max-h-[340px]">
              <table className="bux-table w-full text-sm">
                <thead><tr><th>Qator</th><th>TTY №</th><th>Holat</th><th>Sabab</th></tr></thead>
                <tbody>
                  {res.suspect.map(r => <tr key={`s${r.row}`}><td className="tabular-nums text-slate-500">{r.row}</td><td className="font-medium">{r.number}</td><td><Badge className="bg-amber-50 text-amber-700 ring-amber-200">Shubhali</Badge></td><td className="text-slate-600">{r.reason}</td></tr>)}
                  {res.foreign.map(r => <tr key={`f${r.row}`}><td className="tabular-nums text-slate-500">{r.row}</td><td className="font-medium">{r.number}</td><td><Badge className="bg-slate-100 text-slate-600 ring-slate-200">Begona</Badge></td><td className="text-slate-600">{r.reason}</td></tr>)}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-slate-500 py-4 flex items-center gap-2"><XCircle className="w-4 h-4" />Begona qator yo'q — ro'yxat toza.</p>)}
          </>}
        </div>
      )}
      {retry && <RetryDialog ids={retry} onClose={() => setRetry(null)} onDone={() => { setRetry(null); qc.invalidateQueries({ queryKey: ['bux'] }) }} />}
    </Modal>
  )
}

function Box({ label, value, hint, tone }: { label: string; value: number; hint?: string; tone: 'slate' | 'emerald' | 'rose' | 'amber' }) {
  const t = { slate: 'bg-slate-50 ring-slate-200 text-slate-900', emerald: 'bg-emerald-50 ring-emerald-200 text-emerald-800', rose: 'bg-rose-50 ring-rose-200 text-rose-800', amber: 'bg-amber-50 ring-amber-200 text-amber-800' }[tone]
  return (
    <div className={cx('rounded-2xl ring-1 px-4 py-3', t)}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="text-2xl font-semibold tabular-nums mt-1">{value}</p>
      {hint && <p className="text-xs opacity-70 mt-0.5">{hint}</p>}
    </div>
  )
}

function Trips({ list }: { list: TripView[] }) {
  return (
    <div className="overflow-x-auto max-h-[340px]">
      <table className="bux-table w-full text-sm min-w-[640px]">
        <thead><tr><th>TTY №</th><th>Sana</th><th>Mijoz</th><th>Mashina</th><th className="text-right">Miqdor</th></tr></thead>
        <tbody>
          {list.map(t => (
            <tr key={t.id}>
              <td className="font-medium text-slate-900">{t.ttnNumber}</td>
              <td className="text-slate-600 whitespace-nowrap">{fmtDay(t.date)}</td>
              <td className="max-w-[260px] truncate text-slate-700">{t.buyerName} <span className="text-slate-400 text-xs">{t.buyerTin}</span></td>
              <td><Plate value={t.plateNumber} small /></td>
              <td className="text-right font-semibold tabular-nums">{tons(t.quantity)} t</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const OUTCOME = {
  added: { label: "Qo'shildi", cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  exists: { label: 'Allaqachon bor', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  rejected: { label: 'Qabul qilinmadi', cls: 'bg-rose-50 text-rose-700 ring-rose-200' },
}
const PLACE = { pending: 'Kutilmoqda', written: 'Yozilgan', void: 'Rad / bekor' }

/** Fayldagi har faktura nima bo'ldi: qo'shildi / allaqachon bor / qabul qilinmadi — jami fayldagi songa teng */
function DocResults({ list }: { list: DocResult[] }) {
  const n = (o: DocResult['outcome']) => list.filter(r => r.outcome === o).length
  const order = { rejected: 0, added: 1, exists: 2 }
  const sorted = [...list].sort((a, b) => order[a.outcome] - order[b.outcome])
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-700">Faylda <b>{list.length}</b> ta faktura: <b className="text-emerald-700">{n('added')}</b> qo'shildi, <b>{n('exists')}</b> allaqachon bor, <b className={n('rejected') ? 'text-rose-700' : ''}>{n('rejected')}</b> qabul qilinmadi.</p>
      <div className="overflow-x-auto max-h-[300px] rounded-xl ring-1 ring-slate-200">
        <table className="bux-table w-full text-sm min-w-[600px]">
          <thead><tr><th>Faktura</th><th>Mijoz</th><th>Natija</th><th>Izoh</th></tr></thead>
          <tbody>{sorted.map((r, i) => (
            <tr key={i}>
              <td className="max-w-[200px]">{r.invoiceNumber ? <><p className="font-medium text-slate-900 whitespace-nowrap">№ {r.invoiceNumber}</p><p className="text-xs text-slate-500">{fmtDay(r.invoiceDate)}</p></> : <p className="text-xs text-slate-500 break-all">{r.file}</p>}</td>
              <td className="max-w-[220px] truncate text-slate-700">{r.buyerName || '—'}</td>
              <td className="whitespace-nowrap"><Badge className={OUTCOME[r.outcome].cls}>{OUTCOME[r.outcome].label}</Badge></td>
              <td className="text-slate-600">{[r.reason, r.place && `“${PLACE[r.place]}” bo'limida`].filter(Boolean).join(' · ')}{r.needsTons && <p className="text-rose-700">Tonnani kiriting — tovar tonnada emas</p>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  )
}

/** Faktura ↔ Didox TTY qamrovi: qaysi fakturaga TTY yozilmagan / qisman */
function InvoiceSummary({ r }: { r: InvoiceTtyResult }) {
  const [tab, setTab] = useState<'none' | 'partial' | 'orphans'>(r.counts.none ? 'none' : r.counts.partial ? 'partial' : 'orphans')
  const list = tab === 'none' ? r.none : r.partial
  // Faqat fakturalar ro'yxati (Excel) yuklangan: TTY'lar tekshirilmagan — "hammasi yozilgan" deb ko'rsatilmaydi
  if (!r.facturas && !r.waybills && r.docStatus) return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-slate-800">Fakturalar holati yangilandi</p>
      <DocStatusBlock d={r.docStatus} />
      {!!r.results?.length && <DocResults list={r.results} />}
      <p className="text-sm text-slate-600">Bu faylda TTY'lar yo'q, shuning uchun ular tekshirilmadi. Tekshirish uchun Didox arxivini (zip) ham yuklang.</p>
    </div>
  )
  // Birorta ham faktura/TTY olinmadi — faqat sabablari
  if (!r.facturas && !r.waybills && r.results?.length) return <DocResults list={r.results} />
  return (
    <div className="space-y-3">
      {!!r.results?.length && <DocResults list={r.results} />}
      <p className="text-sm font-semibold text-slate-800">Fakturalar va TTY'lar{r.period ? <span className="font-normal text-slate-500"> · {fmtDay(r.period.from)} — {fmtDay(r.period.to)}</span> : null}</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Box tone="emerald" label="TTY to'liq yozilgan" value={r.counts.full} hint={r.autoWritten ? `${r.autoWritten} tasi Didox'da yozilgan — "yozildi" qilindi` : undefined} />
        <Box tone={r.counts.partial ? 'amber' : 'emerald'} label="Qisman" value={r.counts.partial} hint="qolgan miqdorga TTY kerak" />
        <Box tone={r.counts.none ? 'rose' : 'emerald'} label="TTY yozilmagan" value={r.counts.none} hint={r.counts.none ? 'yordamchi buxgalter yozishi kerak' : 'hammasiga yozilgan'} />
        <Box tone="slate" label="Arxivda" value={r.facturas} hint={`faktura · ${r.waybills} TTY${r.added ? ` · ${r.added} yangi faktura qo'shildi` : ''}`} />
      </div>
      {r.docStatus && <DocStatusBlock d={r.docStatus} />}
      {(r.notOurs > 0 || r.foreign > 0) && <p className="text-xs text-slate-500">Boshqa korxonaning {r.notOurs} ta fakturasi va {r.foreign} ta TTY'si hisobga olinmadi.</p>}
      <div className="flex gap-1 border-b border-slate-100">
        {([['none', `TTY yozilmagan (${r.counts.none})`], ['partial', `Qisman (${r.counts.partial})`], ['orphans', `Fakturasiz TTY (${r.orphans.length})`]] as ['none' | 'partial' | 'orphans', string][]).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('px-3 py-2 text-sm font-medium border-b-2 -mb-px', tab === k ? 'border-indigo-500 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>{l}</button>
        ))}
      </div>
      {tab !== 'orphans' ? (list.length ? (
        <div className="overflow-x-auto max-h-[300px]">
          <table className="bux-table w-full text-sm min-w-[640px]">
            <thead><tr><th>Faktura</th><th>Mijoz</th><th className="text-right">Miqdor</th><th className="text-right">TTY'da</th><th>TTY raqamlari</th></tr></thead>
            <tbody>
              {list.map(i => (
                <tr key={i.id}>
                  <td className="whitespace-nowrap"><p className="font-medium text-slate-900">№ {i.invoiceNumber}</p><p className={cx('text-xs', i.days >= 3 ? 'text-rose-600 font-medium' : 'text-slate-500')}>{fmtDay(i.invoiceDate)} · {i.days} kun</p></td>
                  <td className="max-w-[240px] truncate text-slate-700">{i.buyerName} <span className="text-slate-400 text-xs">{i.buyerTin}</span></td>
                  <td className="text-right tabular-nums">{tons(i.quantity)}</td>
                  <td className="text-right tabular-nums font-semibold">{tons(i.ttyQty)}</td>
                  <td className="text-xs text-slate-500">{i.numbers.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-emerald-700 flex items-center gap-2 py-3"><CheckCircle2 className="w-4 h-4" />Bunday faktura yo'q.</p>) : (r.orphans.length ? (
        <div className="overflow-x-auto max-h-[300px]">
          <p className="text-xs text-slate-500 mb-2">Bu TTY'lar arxivdagi yoki saytdagi birorta fakturaga bog'lanmadi — fakturasi boshqa davrda bo'lishi mumkin; shu davr fakturalari bilan birga yuklang.</p>
          <table className="bux-table w-full text-sm">
            <thead><tr><th>TTY №</th><th>Sana</th><th>Xaridor STIR</th><th>Mashina</th><th className="text-right">Miqdor</th></tr></thead>
            <tbody>{r.orphans.map(o => <tr key={`${o.no}${o.date}`}><td className="font-medium">{o.no}</td><td>{fmtDay(o.date)}</td><td className="tabular-nums">{o.buyerTin}</td><td><Plate value={o.plate} small /></td><td className="text-right tabular-nums">{tons(o.qty)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="text-sm text-emerald-700 flex items-center gap-2 py-3"><CheckCircle2 className="w-4 h-4" />Hamma TTY fakturaga bog'landi.</p>)}
    </div>
  )
}

const DOC_LABEL: Record<string, string> = { signed: 'imzolangan', pending: 'imzo kutilmoqda', draft: 'qoralama', rejected: 'rad etilgan', cancelled: 'bekor qilingan', unknown: "holati noma'lum" }

/** Didox fakturalar ro'yxati: rad etilgan / bekor qilingan fakturalar (TTY talab qilinmaydi) */
function DocStatusBlock({ d }: { d: NonNullable<InvoiceTtyResult['docStatus']> }) {
  const voidCount = (d.byStatus.rejected || 0) + (d.byStatus.cancelled || 0)
  return (
    <div className="rounded-xl ring-1 ring-slate-200 bg-slate-50/60 p-3 text-sm space-y-2">
      <p className="text-slate-700">
        Fakturalar ro'yxati: <b>{d.rows}</b> ta — {Object.entries(d.byStatus).map(([k, n]) => `${n} ${DOC_LABEL[k] || k}`).join(', ')}.
        {' '}Saytdagi {d.matched} ta fakturaga holat yozildi{d.unknown ? `, ${d.unknown} tasi saytda yo'q (arxivni ham yuklang)` : ''}.
      </p>
      {d.stale && <p className="text-amber-800">Ro'yxatdagi eng yangi faktura bir necha kun oldingi. Keyinroq bekor qilingan faktura bo'lsa, unda ko'rinmaydi.</p>}
      {!voidCount && <p className="text-amber-800">Ro'yxatda rad etilgan yoki bekor qilingan faktura yo'q. Didox'da filtr qo'yilmaganini va bekor qilinganlar ham ro'yxatga kirganini tekshiring.</p>}
      {(d.byStatus.unknown || 0) > 0 && <p className="text-rose-700">{d.byStatus.unknown} ta fakturaning holati tushunarsiz — ularga TTY yozilmaydi.</p>}
      {voidCount > 0 && <p className="text-slate-600"><b>{voidCount}</b> ta rad etilgan / bekor qilingan faktura “TTY yozilmagan” va “Kutilmoqda” ro'yxatlaridan chiqarildi.</p>}
      {d.voidedWithTty > 0 && (
        <div className="rounded-lg bg-rose-50 ring-1 ring-rose-200 px-3 py-2 text-rose-800">
          <p className="font-medium flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> {d.voidedWithTty} ta rad/bekor qilingan fakturaga saytda TTY yozilgan — TTY nazoratida bekor qiling yoki Didox'da tekshiring:</p>
          <p className="text-xs mt-1">{d.voided.filter(v => v.hasSiteTty).map(v => `№ ${v.invoiceNumber} (${DOC_LABEL[v.status]})`).join(', ')}</p>
        </div>
      )}
    </div>
  )
}
