import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { BarChart3, Download, Truck, Users, Package, Route } from 'lucide-react'
import buxApi, { downloadFile, errorText } from '../lib/buxApi'
import { fmtDay, tons, uzToday, PACKAGING } from '../lib/format'
import { Card, PageHeader, Button, Input, Stat, Spinner, Empty, Plate } from '../ui/kit'

interface Report {
  from: string; to: string; totalTrips: number; totalTons: number
  byType: Record<string, { trips: number; tons: number }>
  byVehicle: { plateNumber: string; trips: number; tons: number }[]
  byBuyer: { buyerTin: string; buyerName: string; trips: number; tons: number }[]
  byDay: { date: string; trips: number; tons: number }[]
  lateTrips?: number
}

const TYPE_COLOR: Record<string, string> = { bag: '#f59e0b', bulk: '#0ea5e9', any: '#94a3b8' }

export default function ReportPage() {
  const today = uzToday()
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const [exporting, setExporting] = useState(false)
  const { data, isLoading } = useQuery<Report>({
    queryKey: ['bux', 'report', from, to],
    queryFn: async () => (await buxApi.get('/ettn/report', { params: { from, to } })).data.data,
  })

  const presets = [
    { label: 'Bugun', f: today, t: today },
    { label: 'Shu oy', f: today.slice(0, 8) + '01', t: today },
    { label: "O'tgan oy", ...(() => { const d = new Date(today.slice(0, 8) + '01T00:00:00Z'); d.setUTCDate(0); const e = d.toISOString().slice(0, 10); return { f: e.slice(0, 8) + '01', t: e } })() },
    { label: 'Shu yil', f: today.slice(0, 5) + '01-01', t: today },
  ]

  async function exportXlsx() {
    setExporting(true)
    try { await downloadFile('/ettn/report/xlsx', `Reyslar_${fmtDay(from)}_${fmtDay(to)}.xlsx`, { from, to }) }
    catch (err) { toast.error(await errorText(err)) } finally { setExporting(false) }
  }

  const maxVehicle = Math.max(1, ...(data?.byVehicle || []).map(v => v.tons))
  return (
    <div className="bux-rise">
      <PageHeader title="Reyslar hisoboti" icon={<BarChart3 className="w-5 h-5" />} subtitle="Yaratilgan ETTN'lar bo'yicha: yuk turi, mashina va mijoz kesimida"
        actions={<Button icon={<Download className="w-4 h-4" />} loading={exporting} onClick={exportXlsx}>Excel</Button>} />

      <Card className="p-3 mb-5 flex flex-wrap items-center gap-2">
        {presets.map(p => (
          <button key={p.label} onClick={() => { setFrom(p.f); setTo(p.t) }}
            className={`h-8 px-3 rounded-lg text-sm font-medium transition-colors ${from === p.f && to === p.t ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{p.label}</button>
        ))}
        <div className="flex-1" />
        <Input type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} className="w-40 h-9" />
        <span className="text-slate-400">—</span>
        <Input type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} className="w-40 h-9" />
      </Card>

      {isLoading || !data ? <Spinner /> : data.totalTrips === 0 ? (
        <Card><Empty icon={<Route className="w-6 h-6" />} title="Bu davrda reys yo'q" text="Boshqa davrni tanlang yoki fakturalardan ETTN yarating." /></Card>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <Stat label="Jami reys" value={data.totalTrips} hint={data.lateTrips ? `shundan ${data.lateTrips} tasi kechikkan fakturadan` : undefined} icon={<Route className="w-5 h-5" />} />
            <Stat label="Jami yuk" value={<>{tons(data.totalTons, 1)} <span className="text-base font-normal text-slate-400">t</span></>} icon={<Package className="w-5 h-5" />} tone="emerald" />
            <Stat label="Mashinalar" value={data.byVehicle.length} hint={`o'rtacha ${tons(data.totalTons / data.totalTrips, 1)} t / reys`} icon={<Truck className="w-5 h-5" />} tone="sky" />
            <Stat label="Mijozlar" value={data.byBuyer.length} icon={<Users className="w-5 h-5" />} tone="amber" />
          </div>

          <div className="grid xl:grid-cols-[1.6fr_1fr] gap-4">
            <Card className="p-5">
              <p className="font-semibold text-slate-900 mb-4">Kunlar bo'yicha (tonna)</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.byDay.map(d => ({ ...d, label: fmtDay(d.date).slice(0, 5) }))} margin={{ left: -18, right: 4, top: 4 }}>
                    <CartesianGrid vertical={false} stroke="#eef2f7" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: '#eef2ff' }} contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                      formatter={(v: number) => [`${tons(v)} t`, 'Yuk']} labelFormatter={(_l, p) => (p?.[0] ? `${fmtDay(p[0].payload.date)} · ${p[0].payload.trips} reys` : '')} />
                    <Bar dataKey="tons" fill="#6366f1" radius={[6, 6, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="p-5">
              <p className="font-semibold text-slate-900 mb-4">Yuk turi bo'yicha</p>
              <div className="flex h-3 rounded-full overflow-hidden bg-slate-100 mb-5">
                {Object.entries(data.byType).map(([k, v]) => <div key={k} style={{ width: `${(v.tons / data.totalTons) * 100}%`, background: TYPE_COLOR[k] }} />)}
              </div>
              <div className="space-y-3">
                {Object.entries(data.byType).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: TYPE_COLOR[k] }} />
                    <span className="text-sm text-slate-700 flex-1">{PACKAGING[k]?.label || k}</span>
                    <span className="text-sm text-slate-500 tabular-nums">{v.trips} reys</span>
                    <span className="text-sm font-semibold text-slate-900 tabular-nums w-24 text-right">{tons(v.tons)} t</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="grid xl:grid-cols-2 gap-4">
            <Card className="p-5">
              <p className="font-semibold text-slate-900 mb-4">Mashinalar bo'yicha</p>
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto bux-scroll pr-1">
                {data.byVehicle.map(v => (
                  <div key={v.plateNumber} className="flex items-center gap-3">
                    <span className="w-28 shrink-0"><Plate value={v.plateNumber} small /></span>
                    <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${(v.tons / maxVehicle) * 100}%` }} /></div>
                    <span className="text-xs text-slate-500 tabular-nums w-14 text-right">{v.trips} reys</span>
                    <span className="text-sm font-semibold text-slate-900 tabular-nums w-20 text-right">{tons(v.tons, 1)} t</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <p className="font-semibold text-slate-900 mb-4">Mijozlar bo'yicha</p>
              <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto bux-scroll -mx-1">
                {data.byBuyer.map(b => (
                  <div key={b.buyerTin + b.buyerName} className="flex items-center gap-3 px-1 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800 truncate">{b.buyerName || '—'}</p>
                      <p className="text-xs text-slate-400 tabular-nums">{b.buyerTin}</p>
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">{b.trips} reys</span>
                    <span className="text-sm font-semibold text-slate-900 tabular-nums w-20 text-right">{tons(b.tons, 1)} t</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
