import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'
import { FolderArchive, Download, FileSpreadsheet, ChevronDown, Undo2, GitCompareArrows, ShieldCheck, RefreshCw } from 'lucide-react'
import buxApi, { downloadFile, errMsg, errorText } from '../lib/buxApi'
import { fmtDateTime, fmtDay, tons, PACKAGING } from '../lib/format'
import { Card, PageHeader, Button, Badge, Empty, Spinner, Plate, Confirm, cx } from '../ui/kit'
import { useBuxCan } from '../BuxApp'
import DidoxCheckModal from './DidoxCheckModal'
import { STATE } from './TtyPage'

interface Batch { id: string; fileName: string; invoiceCount: number; tripCount: number; totalTons: number; createdByName: string | null; createdAt: string; kind?: string; didoxSent?: number; didoxProblem?: number; didoxChecked?: boolean }

export default function BatchesPage() {
  const qc = useQueryClient()
  const nav = useNavigate()
  const manage = useBuxCan()('ettn.manage')
  const [open, setOpen] = useState<string | null>(null)
  const [cancel, setCancel] = useState<Batch | null>(null)
  const [check, setCheck] = useState<Batch | null>(null)
  const [busy, setBusy] = useState(false)
  const { data = [], isLoading } = useQuery<Batch[]>({ queryKey: ['bux', 'batches'], queryFn: async () => (await buxApi.get('/ettn/batches')).data.data })

  async function doCancel() {
    setBusy(true)
    try { const r = await buxApi.post(`/ettn/batches/${cancel!.id}/cancel`); toast.success(r.data.message); setCancel(null); qc.invalidateQueries({ queryKey: ['bux'] }) }
    catch (err) { toast.error(errMsg(err)) } finally { setBusy(false) }
  }

  return (
    <div className="bux-rise">
      <PageHeader title="Yaratilgan fayllar" icon={<FolderArchive className="w-5 h-5" />} subtitle="Har bir ETTN Excel fayli saqlanadi — istalgan payt qayta yuklab olish mumkin" />
      {isLoading ? <Spinner /> : data.length === 0 ? (
        <Card><Empty icon={<FileSpreadsheet className="w-6 h-6" />} title="Hali fayl yaratilmagan" text="Hisob-fakturalar bo'limida fakturalarni tanlab, “ETTN yaratish” tugmasini bosing." /></Card>
      ) : (
        <div className="space-y-3">
          {data.map(b => (
            <Card key={b.id} className="overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4">
                <button onClick={() => setOpen(open === b.id ? null : b.id)} className="flex items-center gap-4 flex-1 min-w-0 text-left">
                  <div className={cx('w-11 h-11 rounded-2xl bg-gradient-to-br text-white flex items-center justify-center shadow-lg shrink-0', b.kind === 'retry' ? 'from-indigo-500 to-violet-500 shadow-indigo-500/20' : 'from-emerald-500 to-teal-500 shadow-emerald-500/20')}>
                    {b.kind === 'retry' ? <RefreshCw className="w-5 h-5" /> : <FileSpreadsheet className="w-5 h-5" />}</div>
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{b.fileName}{b.kind === 'retry' && <Badge className="ml-2 bg-indigo-50 text-indigo-700 ring-indigo-200">Qayta yuborish</Badge>}</p>
                    <p className="text-xs text-slate-500">{fmtDateTime(b.createdAt)}{b.createdByName ? ` · ${b.createdByName}` : ''}
                      {b.didoxChecked && <Badge className={cx('ml-2', b.didoxSent === b.tripCount ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-rose-200')}>
                        Didox: {b.didoxSent}/{b.tripCount}{b.didoxProblem ? ` · ${b.didoxProblem} muammoli` : ''}</Badge>}
                    </p>
                  </div>
                  <ChevronDown className={cx('w-4 h-4 text-slate-400 transition-transform ml-auto shrink-0', open === b.id && 'rotate-180')} />
                </button>
                <div className="flex items-center gap-4 sm:pl-4 sm:border-l border-slate-100">
                  <div className="text-right"><p className="text-sm font-semibold text-slate-900 tabular-nums">{b.tripCount} reys</p><p className="text-xs text-slate-500">{b.invoiceCount} faktura</p></div>
                  <div className="text-right w-20"><p className="text-sm font-semibold text-slate-900 tabular-nums">{tons(b.totalTons)} t</p></div>
                  <Button size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={() => downloadFile(`/ettn/batches/${b.id}/download`, b.fileName).catch(async e => toast.error(await errorText(e)))}>Yuklab olish</Button>
                  {manage && <Button size="sm" icon={<GitCompareArrows className="w-3.5 h-3.5" />} onClick={() => setCheck(b)}>Didox bilan solishtirish</Button>}
                  <button title="TTY nazoratida ochish" onClick={() => nav(`/bux/ettn/tty?group=all&batch=${b.id}`)} className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"><ShieldCheck className="w-4 h-4" /></button>
                  {manage && <button title="Bekor qilish" onClick={() => setCancel(b)} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><Undo2 className="w-4 h-4" /></button>}
                </div>
              </div>
              {open === b.id && <BatchTrips id={b.id} />}
            </Card>
          ))}
        </div>
      )}
      {check && <DidoxCheckModal batch={check} onClose={() => setCheck(null)} />}
      <Confirm open={!!cancel} danger loading={busy} title="Faylni bekor qilish" confirmText="Bekor qilish" onClose={() => setCancel(null)} onConfirm={doCancel}
        text={cancel?.kind === 'retry'
          ? <>Qayta yuborish fayli o'chiriladi. TTY'lar o'chmaydi — ular “TTY nazorati”da qoladi.</>
          : <>Bu fayl reyslari jurnaldan o'chiriladi va fakturalar <b>qayta yozish</b> uchun “Kutilmoqda” holatiga qaytadi. Fayldagi biror TTY Didox'da yuborilgan bo'lsa, bekor qilinmaydi — kerakli TTY'larni “TTY nazorati”da alohida bekor qiling. <b className="text-rose-700">Bu fayl Didox'ga yuklangan bo'lsa, bekor qilmang</b> — aks holda TTY'lar ikkinchi marta ketadi.</>} />
    </div>
  )
}

function BatchTrips({ id }: { id: string }) {
  const { data, isLoading } = useQuery<any>({ queryKey: ['bux', 'batch', id], queryFn: async () => (await buxApi.get(`/ettn/batches/${id}`)).data.data })
  if (isLoading) return <Spinner className="py-8" />
  return (
    <div className="border-t border-slate-100 overflow-x-auto bux-fade">
      <table className="bux-table w-full text-sm min-w-[720px]">
        <thead><tr><th>TTN №</th><th>Sana</th><th>Mijoz</th><th>Yuk turi</th><th>Mashina</th><th className="text-right">Miqdor</th><th>Didox</th></tr></thead>
        <tbody>
          {data.trips.map((t: any) => (
            <tr key={t.id}>
              <td className="font-medium text-slate-900">{t.ttnNumber}</td>
              <td className="text-slate-600 whitespace-nowrap">{fmtDay(t.date)}{t.lateDays > 0 && <Badge className="ml-2 bg-amber-50 text-amber-700 ring-amber-200" >Kechikkan · {t.lateDays} kun</Badge>}</td>
              <td className="max-w-[280px] truncate text-slate-700">{t.buyerName}</td>
              <td><Badge className={PACKAGING[t.packaging]?.cls}>{PACKAGING[t.packaging]?.short}</Badge></td>
              <td><Plate value={t.plateNumber} small /></td>
              <td className="text-right font-semibold tabular-nums">{tons(t.quantity)} t</td>
              <td>{t.state && STATE[t.state as keyof typeof STATE] ? <Badge className={STATE[t.state as keyof typeof STATE].cls}>{STATE[t.state as keyof typeof STATE].label}</Badge> : <span className="text-xs text-slate-400">—</span>}{t.attempts > 1 && <span className="ml-1 text-[11px] text-indigo-600">{t.attempts}-urinish</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
