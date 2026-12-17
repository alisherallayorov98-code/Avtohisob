import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { FileText, Truck, CalendarCheck, Wrench, ArrowRight, Upload, FileSpreadsheet, Download, Sparkles, AlertTriangle, Clock } from 'lucide-react'
import buxApi, { downloadFile } from '../lib/buxApi'
import { fmtDay, fmtDateTime, tons } from '../lib/format'
import { Card, Stat, Spinner, Button, Empty } from '../ui/kit'
import { useBuxAuthStore } from '../stores/buxAuthStore'
import { useAuthStore } from '../../../stores/authStore'

interface Dash {
  today: string
  pending: { count: number; tons: number }
  todayStats: { trips: number; tons: number; vehiclesBusy: number }
  month: { trips: number; tons: number }
  fleet: { total: number; available: number; repair: number; didoxBlocked?: number }
  customers: number
  tty?: { problem: number; waiting: number; waitingOld: number }
  invoiceTty?: { none: number; noneOld: number; partial: number }
  days: { date: string; trips: number; tons: number }[]
  recentBatches: { id: string; fileName: string; tripCount: number; totalTons: number; createdByName: string; createdAt: string }[]
}

function greeting() {
  const h = new Date(Date.now() + 5 * 3600_000).getUTCHours()
  return h < 11 ? 'Xayrli tong' : h < 17 ? 'Xayrli kun' : 'Xayrli kech'
}

export default function DashboardPage() {
  const { data, isLoading } = useQuery<Dash>({ queryKey: ['bux', 'dashboard'], queryFn: async () => (await buxApi.get('/dashboard')).data.data })
  const buxUser = useBuxAuthStore(s => s.user)
  const mainUser = useAuthStore(s => s.user)
  const firstName = (buxUser?.fullName || mainUser?.fullName || '').split(/\s+/)[0]

  if (isLoading || !data) return <Spinner />
  const chart = data.days.map(d => ({ ...d, label: fmtDay(d.date).slice(0, 5) }))
  const empty = data.fleet.total === 0 && data.pending.count === 0 && data.month.trips === 0

  return (
    <div className="space-y-6 bux-rise">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 text-white p-6 md:p-8 shadow-xl shadow-indigo-600/20">
        <div className="absolute -right-16 -top-24 w-80 h-80 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute right-24 -bottom-24 w-64 h-64 rounded-full bg-fuchsia-400/20 blur-2xl" />
        <div className="relative flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-indigo-100 text-sm">{greeting()}{firstName ? `, ${firstName}` : ''} 👋</p>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight mt-1">
              {data.pending.count > 0
                ? <>{data.pending.count} ta faktura TTN kutmoqda</>
                : <>Hamma fakturalarga TTN yozilgan</>}
            </h1>
            <p className="text-indigo-100/90 mt-2 text-sm">
              {data.pending.count > 0 ? `Jami ${tons(data.pending.tons)} tonna yuk — taqsimlash uchun tayyor.` : "Yangi hisob-fakturalarni yuklang — qolganini tizim o'zi bajaradi."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/bux/ettn/fakturalar?upload=1">
              <Button className="bg-white/15 text-white ring-white/25 hover:bg-white/25 shadow-none" icon={<Upload className="w-4 h-4" />}>PDF yuklash</Button>
            </Link>
            {data.pending.count > 0 && (
              <Link to="/bux/ettn/fakturalar?status=pending">
                <Button className="bg-white text-indigo-700 ring-white hover:bg-indigo-50" icon={<Sparkles className="w-4 h-4" />}>ETTN yaratish</Button>
              </Link>
            )}
          </div>
        </div>
      </div>

      {empty && (
        <Card>
          <Empty icon={<Sparkles className="w-6 h-6" />} title="Boshlash uchun 3 qadam"
            text={<>1) <Link className="text-indigo-600 hover:underline" to="/bux/ettn/mashinalar">Mashinalarni</Link> qo'shing (yoki AutoHisob'dan import qiling) · 2) <Link className="text-indigo-600 hover:underline" to="/bux/sozlamalar">Sozlamalarda</Link> yuklash manzilini kiriting · 3) Hisob-faktura PDF'larini yuklang. Desktop AvtoETTN'dan ko'chayotgan bo'lsangiz — Sozlamalar → Import.</>} />
        </Card>
      )}

      {data.invoiceTty && (data.invoiceTty.none > 0 || data.invoiceTty.partial > 0) && (
        <Card className="p-4 ring-amber-200 bg-amber-50/60">
          <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0"><FileText className="w-5 h-5" /></div>
              <div>
                <p className="font-semibold text-slate-900">TTY yozilmagan fakturalar</p>
                <p className="text-sm text-slate-600 mt-0.5">
                  {data.invoiceTty.none > 0 && <><b className="text-rose-700">{data.invoiceTty.none}</b> ta fakturaga TTY umuman yozilmagan{data.invoiceTty.noneOld > 0 && <> (<b>{data.invoiceTty.noneOld}</b> tasi 3 kundan ortiq)</>}</>}
                  {data.invoiceTty.none > 0 && data.invoiceTty.partial > 0 && ' · '}
                  {data.invoiceTty.partial > 0 && <><b>{data.invoiceTty.partial}</b> tasiga qisman</>}
                </p>
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              {data.invoiceTty.partial > 0 && <Link to="/bux/ettn/fakturalar?tty=partial"><Button>Qisman</Button></Link>}
              {data.invoiceTty.none > 0 && <Link to="/bux/ettn/fakturalar?tty=none"><Button variant="primary" icon={<ArrowRight className="w-4 h-4" />}>TTY yozish</Button></Link>}
            </div>
          </div>
        </Card>
      )}

      {data.tty && (data.tty.problem > 0 || data.tty.waitingOld > 0) && (
        <Card className="p-4 ring-rose-200 bg-rose-50/60">
          <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0"><AlertTriangle className="w-5 h-5" /></div>
              <div>
                <p className="font-semibold text-slate-900">Didox: diqqat talab qiladigan TTY'lar</p>
                <p className="text-sm text-slate-600 mt-0.5">
                  {data.tty.problem > 0 && <><b className="text-rose-700">{data.tty.problem}</b> ta TTY o'tmagan, rad etilgan yoki qoralamada</>}
                  {data.tty.problem > 0 && data.tty.waitingOld > 0 && ' · '}
                  {data.tty.waitingOld > 0 && <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /><b>{data.tty.waitingOld}</b> tasi 3 kundan beri tasdiqlanmagan</span>}
                </p>
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              {data.tty.waitingOld > 0 && <Link to="/bux/ettn/tty?group=waiting"><Button>Kutilayotganlar</Button></Link>}
              {data.tty.problem > 0 && <Link to="/bux/ettn/tty?group=problem"><Button variant="primary" icon={<ArrowRight className="w-4 h-4" />}>Muammolarni hal qilish</Button></Link>}
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <Stat label="TTN kutayotgan" value={data.pending.count} hint={`${tons(data.pending.tons)} t yuk`} icon={<FileText className="w-5 h-5" />} tone="amber" />
        <Stat label="Bugungi reyslar" value={data.todayStats.trips} hint={`${tons(data.todayStats.tons)} t · ${data.todayStats.vehiclesBusy} ta mashina`} icon={<CalendarCheck className="w-5 h-5" />} tone="indigo" />
        <Stat label="Shu oy" value={tons(data.month.tons, 1)} hint={`tonna · ${data.month.trips} reys`} icon={<FileSpreadsheet className="w-5 h-5" />} tone="emerald" />
        <Stat label="Tayyor mashinalar" value={<>{data.fleet.available}<span className="text-base text-slate-400 font-normal"> / {data.fleet.total}</span></>}
          hint={data.fleet.didoxBlocked ? <Link to="/bux/ettn/mashinalar" className="text-rose-600 hover:underline">{data.fleet.didoxBlocked} tasini Didox rad etgan</Link> : data.fleet.repair ? <span className="inline-flex items-center gap-1"><Wrench className="w-3 h-3" /> {data.fleet.repair} tasi ta'mirda</span> : `${data.customers} ta mijoz`} icon={<Truck className="w-5 h-5" />} tone="sky" />
      </div>

      <div className="grid xl:grid-cols-[1.6fr_1fr] gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="font-semibold text-slate-900">So'nggi 14 kun</p>
              <p className="text-xs text-slate-500">Kunlik tashilgan yuk (tonna)</p>
            </div>
            <Link to="/bux/ettn/hisobot" className="text-sm text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1">Hisobot <ArrowRight className="w-3.5 h-3.5" /></Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart} margin={{ left: -18, right: 4, top: 4 }}>
                <defs>
                  <linearGradient id="buxArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#eef2f7" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px -12px rgba(15,23,42,.25)', fontSize: 12 }}
                  formatter={(v: number, k: string) => [k === 'tons' ? `${tons(v)} t` : v, k === 'tons' ? 'Yuk' : 'Reys']}
                  labelFormatter={(_l, p) => (p?.[0] ? `${fmtDay(p[0].payload.date)} · ${p[0].payload.trips} reys` : '')}
                />
                <Area type="monotone" dataKey="tons" stroke="#6366f1" strokeWidth={2.2} fill="url(#buxArea)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <p className="font-semibold text-slate-900">So'nggi ETTN fayllar</p>
            <Link to="/bux/ettn/fayllar" className="text-sm text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1">Barchasi <ArrowRight className="w-3.5 h-3.5" /></Link>
          </div>
          {data.recentBatches.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">Hali fayl yaratilmagan</p>
          ) : (
            <div className="divide-y divide-slate-100 -mx-1">
              {data.recentBatches.map(b => (
                <div key={b.id} className="flex items-center gap-3 px-1 py-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100 flex items-center justify-center shrink-0"><FileSpreadsheet className="w-4 h-4" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800 truncate">{b.tripCount} reys · {tons(b.totalTons)} t</p>
                    <p className="text-xs text-slate-500 truncate">{fmtDateTime(b.createdAt)} · {b.createdByName}</p>
                  </div>
                  <button onClick={() => downloadFile(`/ettn/batches/${b.id}/download`, b.fileName)} className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50" title="Yuklab olish">
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
