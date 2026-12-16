import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Upload, Download, CheckCircle2, XCircle, AlertTriangle, FileSpreadsheet } from 'lucide-react'
import buxApi, { downloadFile, errMsg, errorText } from '../lib/buxApi'
import { fmtDay, tons } from '../lib/format'
import { Modal, Button, Badge, Plate, cx } from '../ui/kit'

interface TripView { id: string; ttnNumber: string; date: string; buyerName: string; buyerTin: string; plateNumber: string; quantity: number }
interface RowView { row: number; number: string; reason?: string }
interface Result {
  total: number
  counts: { sent: number; missing: number; draft: number; rejected: number; foreign: number; suspect: number; duplicates: number }
  newlySent: number
  missing: TripView[]; draft: TripView[]; rejected: TripView[]
  suspect: RowView[]; foreign: RowView[]; duplicates: string[]; warnings: string[]; fileRows: number; archiveDocs?: number; skippedDocs?: number
}

type Tab = 'missing' | 'other' | 'ignored'

/**
 * Didox bilan solishtirish: Didox'dan yuklab olingan "yuborilgan TTY" ro'yxati shu fayl reyslari bilan solishtiriladi.
 * Begona (boshqa korxona / bu faylda yo'q raqam) va shubhali (raqam mos, sana yoki xaridor boshqa) qatorlar hech narsaga ta'sir qilmaydi.
 */
export default function DidoxCheckModal({ batch, onClose }: { batch: { id: string; fileName: string; tripCount: number }; onClose: () => void }) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Result | null>(null)
  const [tab, setTab] = useState<Tab>('missing')

  async function upload(files: FileList | null) {
    if (!files?.length) return
    const fd = new FormData()
    for (const f of Array.from(files)) fd.append('files', f)
    setBusy(true)
    try {
      const r = await buxApi.post(`/ettn/batches/${batch.id}/didox-check`, fd, { timeout: 300000 })
      const d: Result = r.data.data
      setRes(d)
      setTab(d.counts.missing ? 'missing' : d.counts.draft + d.counts.rejected ? 'other' : 'ignored')
      qc.invalidateQueries({ queryKey: ['bux'] })
    } catch (err: any) {
      toast.error(err?.response?.status === 413 ? 'Fayl juda katta (50 MB dan oshiq) — arxivni bir necha qismga bo\'lib yuklang' : errMsg(err))
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  async function downloadMissing() {
    const name = `TTN_Didox_qayta_${res?.counts.missing ?? ''}reys.xlsx`
    try { await downloadFile(`/ettn/batches/${batch.id}/missing`, name) } catch (e) { toast.error(await errorText(e)) }
  }

  const c = res?.counts
  return (
    <Modal open onClose={onClose} size="xl" title="Didox bilan solishtirish" subtitle={batch.fileName}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Yopish</Button>
        <Button icon={<Upload className="w-4 h-4" />} loading={busy} onClick={() => fileRef.current?.click()}>{res ? 'Yana fayl yuklash' : 'Didox arxivi / ro\'yxatini yuklash'}</Button>
        {!!c?.missing && <Button variant="primary" icon={<Download className="w-4 h-4" />} onClick={downloadMissing}>O'tmay qolganlar Excel ({c.missing})</Button>}
      </>}>
      <input ref={fileRef} type="file" multiple accept=".zip,.xlsx,.csv,application/zip" className="hidden" onChange={e => upload(e.target.files)} />

      {!res ? (
        <div className="text-sm text-slate-600 space-y-3">
          <p>Didox'dan yuklab olingan <b>hujjatlar arxivini (zip)</b> yoki yuborilgan TTY'lar ro'yxatini (Excel — xlsx/csv) shu yerga yuklang. Bir nechta fayl bo'lsa, hammasini birdan tanlang.</p>
          <ul className="list-disc pl-5 space-y-1 text-slate-500">
            <li>Shu fayldagi <b>{batch.tripCount}</b> ta TTY raqami, sanasi va xaridor STIR'i bo'yicha solishtiriladi.</li>
            <li>Arxivdagi hisob-faktura va boshqa hujjatlar o'tkazib yuboriladi — faqat TTY'lar olinadi.</li>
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
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Box tone="slate" label="Jami TTY" value={res.total} hint="shu faylda" />
            <Box tone="emerald" label="Didox'da bor" value={c!.sent} hint={res.newlySent ? `+${res.newlySent} shu yuklashda` : undefined} />
            <Box tone={c!.missing ? 'rose' : 'emerald'} label="O'tmay qolgan" value={c!.missing} hint={c!.missing ? 'qayta yuborish kerak' : 'hammasi o\'tgan'} />
            <Box tone="amber" label="Qoralama / rad" value={c!.draft + c!.rejected} hint="Didox'da tekshiring" />
          </div>
          <p className={cx('text-sm rounded-xl px-3 py-2 ring-1', c!.sent + c!.missing + c!.draft + c!.rejected === res.total ? 'bg-slate-50 ring-slate-200 text-slate-600' : 'bg-rose-50 ring-rose-200 text-rose-700')}>
            Tekshiruv: {c!.sent} + {c!.missing} + {c!.draft + c!.rejected} = <b>{c!.sent + c!.missing + c!.draft + c!.rejected}</b> / {res.total} TTY.
            {res.archiveDocs ? <>Arxivda {res.archiveDocs} ta TTY{res.skippedDocs ? ` (+${res.skippedDocs} ta boshqa hujjat o'tkazildi)` : ''}; </> : <>Ro'yxatda {res.fileRows} qator; </>}
            {c!.foreign} ta begona va {c!.suspect} ta shubhali hisobga olinmadi.
          </p>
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
        </div>
      )}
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
