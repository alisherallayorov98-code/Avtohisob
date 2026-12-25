// ETTN yaratish oynasi: avtomatik taqsimot → qo'lda tuzatish → manzil → Excel.

import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Sparkles, Plus, Trash2, AlertTriangle, RefreshCw, FileSpreadsheet, MapPin, Truck, CheckCircle2, CalendarDays, Wrench, Clock } from 'lucide-react'
import buxApi, { saveBlob } from '../lib/buxApi'
import { tons, fmtDay, PACKAGING } from '../lib/format'
import { Modal, Button, Badge, Input, Select, Segmented, Plate, Spinner, cx } from '../ui/kit'
import AddressPicker, { Address, emptyAddress } from '../ui/AddressPicker'

interface PlanInvoice { id: string; invoiceNumber: string; invoiceDate: string; buyerName: string; buyerTin: string; quantity: number; fullQuantity?: number; topUp?: boolean; contractNumber: string | null; contractDate: string | null; written: boolean; groups: { packaging: string; quantity: number }[] }
interface PlanVehicle { id: string; plateNumber: string; vehicleModel: string | null; driverName: string | null; driverPinfl: string | null; maxCapacity: number; maxDailyTrips: number; cargoType: string; customerTin: string | null; isActive: boolean; available: boolean; tripsToday: number; pausedUntil: string | null }
interface TtnDate { date: string; auto: string; lateDays: number; backdated: boolean; future: boolean; error: string | null }
interface Plan {
  today: string
  backdateDays: number
  ttnDates: Record<string, TtnDate>
  tripsOn: Record<string, Record<string, number>>
  invoices: PlanInvoice[]
  allocations: { invoiceId: string; vehicleId: string; packaging: string; tripIndex: number; quantity: number }[]
  remaining: { invoiceId: string; packaging?: string; remainingQty: number; reason?: string }[]
  vehicles: PlanVehicle[]
  addresses: Record<string, Address[]>
  suggested: Record<string, { address: Address; source: 'saved' | 'soliq' | 'invoice' | 'none'; exact: boolean }>
  soliqEnabled: boolean
  statusErrors?: string[]
}

const SOURCE_BADGE: Record<string, { label: string; cls: string }> = {
  saved: { label: 'Saqlangan manzil', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  soliq: { label: 'Soliq bazasidan', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  invoice: { label: 'Fakturadan olindi', cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
  none: { label: 'Manzil topilmadi', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
}
interface Row { key: string; invoiceId: string; vehicleId: string; quantity: string; packaging: string }

let seq = 0
const newKey = () => `r${++seq}`
const r3 = (n: number) => Math.round(n * 1000) / 1000
const addDaysIso = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10)
const isoDay = (d: string) => (/^\d{2}\.\d{2}\.\d{4}$/.test(d) ? d.split('.').reverse().join('-') : d.slice(0, 10))
const worksOn = (v: PlanVehicle, day: string) => v.isActive !== false && !(v.pausedUntil && v.pausedUntil >= day)
interface Section { code: string; title: string; details: string[]; danger?: boolean }

export default function DispatchModal({ invoiceIds, onClose }: { invoiceIds: string[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [dates, setDates] = useState<Record<string, string>>({}) // faqat qo'lda o'zgartirilgan TTY sanalari
  const [overrides, setOverrides] = useState<Record<string, 'auto' | 'bag' | 'bulk'>>({})
  const [plan, setPlan] = useState<Plan | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [addr, setAddr] = useState<Record<string, Address>>({})
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [confirm, setConfirm] = useState<{ sections: Section[]; confirmed: string[] } | null>(null)
  const [noDup, setNoDup] = useState(false) // "Didox'da yo'qligini tekshirdim"

  async function runPlan(nextOverrides = overrides, nextDates = dates) {
    setLoading(true); setErrors([])
    try {
      const packaging: Record<string, string | null> = {}
      for (const [k, v] of Object.entries(nextOverrides)) if (v !== 'auto') packaging[k] = v
      const res = await buxApi.post('/ettn/plan', { invoiceIds, dates: nextDates, packaging })
      const p: Plan = res.data.data
      setPlan(p)
      setErrors(p.statusErrors || [])
      setRows(p.allocations.map(a => ({ key: newKey(), invoiceId: a.invoiceId, vehicleId: a.vehicleId, quantity: String(a.quantity), packaging: a.packaging })))
      setAddr(prev => {
        const next = { ...prev }
        for (const inv of p.invoices) if (!next[inv.id]) {
          const sug = p.suggested?.[inv.id]?.address
          next[inv.id] = sug ? { oblastCode: sug.oblastCode, rayonCode: sug.rayonCode, addressText: sug.addressText, street: sug.street || '', house: sug.house || '' } : emptyAddress()
        }
        return next
      })
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Taqsimotni hisoblab bo'lmadi")
    } finally { setLoading(false) }
  }

  useEffect(() => { runPlan() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const vehicleMap = useMemo(() => new Map((plan?.vehicles || []).map(v => [v.id, v])), [plan])
  const sums = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of rows) m[r.invoiceId] = r3((m[r.invoiceId] || 0) + (Number(r.quantity) || 0))
    return m
  }, [rows])
  const totalTons = r3(rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0))
  const vehiclesUsed = new Set(rows.map(r => r.vehicleId)).size

  const setRow = (key: string, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...patch } : r)))
  const addRow = (inv: PlanInvoice) => {
    const left = r3(inv.quantity - (sums[inv.id] || 0))
    const day = plan?.ttnDates[inv.id]?.date || plan?.today || ''
    const firstFree = plan?.vehicles.find(v => worksOn(v, day) && !rows.some(r => r.vehicleId === v.id)) || plan?.vehicles.find(v => worksOn(v, day))
    setRows(rs => [...rs, { key: newKey(), invoiceId: inv.id, vehicleId: firstFree?.id || '', quantity: String(Math.max(0, Math.min(left, firstFree?.maxCapacity || left))), packaging: inv.groups[0]?.packaging || 'any' }])
  }

  async function generate(confirmed: string[] = []) {
    const local: string[] = []
    for (const inv of plan!.invoices) {
      const a = addr[inv.id]
      if (!rows.some(r => r.invoiceId === inv.id)) continue
      if (!a?.street?.trim() && !a?.house?.trim()) local.push(`№ ${inv.invoiceNumber}: tushirish manzilini kiriting (ko'cha va uy)`)
      else if (!a.rayonCode) local.push(`№ ${inv.invoiceNumber}: tumanni tanlang`)
      else if (!a.street?.trim()) local.push(`№ ${inv.invoiceNumber}: ko'chani kiriting`)
      else if (!a.house?.trim()) local.push(`№ ${inv.invoiceNumber}: uy raqamini kiriting`)
    }
    for (const r of rows) if (!r.vehicleId) local.push('Mashinasi tanlanmagan reys bor')
    for (const inv of plan!.invoices) { const e = plan!.ttnDates[inv.id]?.error; if (e && rows.some(r => r.invoiceId === inv.id)) local.push(`№ ${inv.invoiceNumber}: ${e}`) }
    if (!rows.length) local.push("Taqsimot bo'sh")
    if (local.length) { setErrors([...new Set(local)]); return }

    setGenerating(true); setErrors([])
    try {
      const res = await buxApi.post('/ettn/generate', {
        dates: Object.fromEntries(plan!.invoices.map(inv => [inv.id, plan!.ttnDates[inv.id]?.date])),
        allocations: rows.map(r => ({ invoiceId: r.invoiceId, vehicleId: r.vehicleId, quantity: Number(r.quantity) || 0, packaging: r.packaging, address: addr[r.invoiceId] })),
        confirmed,
      }, { responseType: 'blob' })
      const name = decodeURIComponent(res.headers['x-file-name'] || `ETTN_${fmtDay(plan!.today)}.xlsx`)
      saveBlob(res.data, name)
      toast.success(`ETTN fayli tayyor: ${rows.length} reys, ${tons(totalTons)} t`)
      qc.invalidateQueries({ queryKey: ['bux'] })
      onClose()
    } catch (err: any) {
      let body: any = null
      try { body = JSON.parse(await (err?.response?.data as Blob).text()) } catch { /* */ }
      if (body?.code === 'CONFIRM') { setNoDup(false); setConfirm({ sections: body.sections, confirmed }) }
      else if (body?.errors) setErrors(body.errors)
      else toast.error(body?.error || "Faylni yaratib bo'lmadi")
    } finally { setGenerating(false) }
  }

  // Tasdiq faqat shu urinishga: orqaga qaytib tuzatilsa, hammasi qaytadan tekshiriladi
  function acceptConfirm() {
    const codes = [...confirm!.confirmed, ...confirm!.sections.map(s => s.code)]
    setConfirm(null); generate(codes)
  }
  const danger = confirm?.sections.some(s => s.danger)

  const footer = plan && (
    <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-4 text-sm text-slate-600">
        <span><b className="text-slate-900 tabular-nums">{rows.length}</b> reys</span>
        <span><b className="text-slate-900 tabular-nums">{tons(totalTons)}</b> t</span>
        <span><b className="text-slate-900 tabular-nums">{vehiclesUsed}</b> mashina</span>
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onClose}>Bekor qilish</Button>
        <Button variant="success" size="lg" loading={generating} icon={<FileSpreadsheet className="w-4 h-4" />} onClick={() => generate()}>Excel yaratish</Button>
      </div>
    </div>
  )

  return (
    <Modal open onClose={onClose} size="full" title={<span className="inline-flex items-center gap-2"><Sparkles className="w-5 h-5 text-indigo-500" /> ETTN yaratish</span>}
      subtitle={`${invoiceIds.length} ta faktura · yuk mashinalarga avtomatik taqsimlandi, kerak bo'lsa tuzating`} footer={footer}>
      {!plan ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-indigo-50/60 ring-1 ring-indigo-100">
            <CalendarDays className="w-4 h-4 text-indigo-500 shrink-0" />
            <span className="text-sm text-slate-700">
              TTY sanasi avtomatik: {fmtDay(plan.today)} dan <b>{plan.backdateDays} kun</b> ortgacha ({fmtDay(addDaysIso(plan.today, -plan.backdateDays))}) — faktura sanasi, eskiroq fakturaga — bugungi sana.
              <span className="text-slate-500"> Kunlik reys limiti har TTY sanasi bo'yicha.</span>
            </span>
            <div className="flex-1" />
            <Button size="sm" variant="secondary" loading={loading} icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => runPlan()}>Qayta taqsimlash</Button>
          </div>

          {errors.length > 0 && (
            <div className="rounded-2xl bg-rose-50 ring-1 ring-rose-200 p-4">
              <p className="font-medium text-rose-800 flex items-center gap-2 mb-2"><AlertTriangle className="w-4 h-4" /> Kamchiliklarni tuzating</p>
              <ul className="text-sm text-rose-700 space-y-1 list-disc pl-5">{errors.map(e => <li key={e}>{e}</li>)}</ul>
            </div>
          )}

          {plan.vehicles.length === 0 && (
            <div className="rounded-2xl bg-amber-50 ring-1 ring-amber-200 p-4 text-sm text-amber-800 flex items-center gap-2"><Truck className="w-4 h-4" /> Mashinalar ro'yxati bo'sh — avval "Mashinalar" bo'limida qo'shing.</div>
          )}

          {plan.invoices.map(inv => {
            const invRows = rows.filter(r => r.invoiceId === inv.id)
            const sum = sums[inv.id] || 0
            const pct = inv.quantity > 0 ? Math.min(100, (sum / inv.quantity) * 100) : 0
            const over = sum > inv.quantity + 0.001
            const full = Math.abs(sum - inv.quantity) <= 0.001
            const rem = plan.remaining.filter(x => x.invoiceId === inv.id)
            const saved = plan.addresses[inv.buyerTin] || []
            const sug = plan.suggested?.[inv.id]
            const cur = addr[inv.id]
            const td = plan.ttnDates[inv.id]
            const day = td?.date || plan.today
            const dayTrips = plan.tripsOn[day] || {}
            return (
              <div key={inv.id} className={cx('rounded-2xl ring-1 overflow-hidden', over ? 'ring-rose-200' : 'ring-slate-200')}>
                <div className="px-4 py-3 bg-slate-50/80 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900">№ {inv.invoiceNumber}</span>
                      <span className="text-xs text-slate-500">{fmtDay(inv.invoiceDate)}</span>
                      {inv.fullQuantity !== undefined && inv.fullQuantity > inv.quantity + 0.001 && <Badge className="bg-sky-50 text-sky-700 ring-sky-200">{inv.quantity > 0 ? `Qolgani: ${tons(inv.quantity)} / ${tons(inv.fullQuantity)} t` : "TTY to'liq yozilgan"}</Badge>}
                      {inv.written && !inv.topUp && <Badge className="bg-amber-50 text-amber-700 ring-amber-200">TTN avval yozilgan</Badge>}
                      {inv.groups.map(g => <Badge key={g.packaging} className={PACKAGING[g.packaging]?.cls}>{PACKAGING[g.packaging]?.short} · {tons(g.quantity)} t</Badge>)}
                    </div>
                    <p className="text-sm text-slate-600 truncate mt-0.5">{inv.buyerName} <span className="text-slate-400">· STIR {inv.buyerTin}</span></p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-xs text-slate-500">TTY sanasi:</span>
                    <Input type="date" value={day} min={isoDay(inv.invoiceDate)} max={plan.today}
                      onChange={e => { if (!e.target.value) return; const d = { ...dates, [inv.id]: e.target.value }; setDates(d); runPlan(overrides, d) }}
                      className={cx('w-40 h-8 text-sm', td?.error ? 'ring-rose-300 bg-rose-50' : td?.backdated && 'ring-amber-300 bg-amber-50')} />
                    {td?.lateDays > 0 && <Badge className="bg-amber-50 text-amber-700 ring-amber-200"><Clock className="w-3 h-3" />Kechikkan · {td.lateDays} kun</Badge>}
                    {td?.backdated && <span title={`Bugundan ${plan.backdateDays} kundan orqa — faqat mijoz rozi bo'lsa`} className="text-amber-500"><AlertTriangle className="w-4 h-4" /></span>}
                    {td?.error && <span className="text-xs text-rose-600">{td.error}</span>}
                    {dates[inv.id] && dates[inv.id] !== td?.auto && (
                      <button className="text-xs text-indigo-600 hover:underline" onClick={() => { const d = { ...dates }; delete d[inv.id]; setDates(d); runPlan(overrides, d) }}>avtomatik</button>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-slate-500">Yuk turi:</span>
                    <Segmented size="sm" value={overrides[inv.id] || 'auto'}
                      onChange={v => { const o = { ...overrides, [inv.id]: v }; setOverrides(o); runPlan(o) }}
                      options={[{ value: 'auto', label: 'Avto' }, { value: 'bag', label: 'Qopli' }, { value: 'bulk', label: 'Sochma' }]} />
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className={cx('font-medium', over ? 'text-rose-600' : full ? 'text-emerald-600' : 'text-amber-600')}>
                        {over ? 'Ortiqcha taqsimlangan!' : full ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> To'liq taqsimlandi</span> : `Taqsimlanmagan: ${tons(r3(inv.quantity - sum))} t`}
                      </span>
                      <span className="text-slate-500 tabular-nums">{tons(sum)} / {tons(inv.quantity)} t</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className={cx('h-full rounded-full transition-all duration-300', over ? 'bg-rose-500' : full ? 'bg-emerald-500' : 'bg-amber-400')} style={{ width: `${pct}%` }} />
                    </div>
                    {rem.map((x, i) => (
                      <p key={i} className="text-xs text-amber-700 mt-2 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" />
                        {PACKAGING[x.packaging || 'any']?.short}: {tons(x.remainingQty)} t sig'madi — {x.reason === 'trip_limit' ? 'mashinalarning kunlik reys limiti tugadi' : 'bu turdagi yuk uchun mos mashina yo\'q'}
                      </p>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {invRows.map((r, idx) => {
                      const v = vehicleMap.get(r.vehicleId)
                      const overCap = v && Number(r.quantity) > v.maxCapacity + 0.001
                      return (
                        <div key={r.key} className="grid grid-cols-[28px_1fr_110px_110px_36px] sm:grid-cols-[28px_minmax(0,1fr)_140px_130px_36px] items-center gap-2">
                          <span className="text-xs font-medium text-slate-400 tabular-nums text-center">{idx + 1}</span>
                          <div className="flex items-center gap-2 min-w-0">
                            <Select value={r.vehicleId} onChange={e => setRow(r.key, { vehicleId: e.target.value })} className="h-9">
                              <option value="">— mashina —</option>
                              {plan.vehicles.map(o => (
                                <option key={o.id} value={o.id} disabled={!worksOn(o, day) && o.id !== r.vehicleId}>
                                  {o.plateNumber} · {tons(o.maxCapacity)} t{o.driverName ? ` · ${o.driverName}` : ''}{!worksOn(o, day) ? ' (ishlamaydi)' : ''}{dayTrips[o.id] ? ` · ${fmtDay(day).slice(0, 5)} da ${dayTrips[o.id]} reys` : ''}
                                </option>
                              ))}
                            </Select>
                            {v && <span className="hidden md:inline-flex"><Plate value={v.plateNumber} small /></span>}
                            {v && !v.driverPinfl && <span title="Haydovchi JShShIR kiritilmagan" className="text-amber-500"><AlertTriangle className="w-4 h-4" /></span>}
                            {v?.pausedUntil && v.pausedUntil >= day && <span title={`Ta'mirda: ${fmtDay(v.pausedUntil)} gacha`} className="text-slate-400"><Wrench className="w-4 h-4" /></span>}
                          </div>
                          <Select value={r.packaging} onChange={e => setRow(r.key, { packaging: e.target.value })} className="h-9 text-xs">
                            <option value="any">Aniqlanmagan</option>
                            <option value="bag">Qopli</option>
                            <option value="bulk">Sochma</option>
                          </Select>
                          <div className="relative">
                            <Input type="number" step="0.001" min="0" value={r.quantity} onChange={e => setRow(r.key, { quantity: e.target.value })}
                              className={cx('h-9 pr-7 text-right tabular-nums', overCap && 'ring-amber-300 bg-amber-50')} />
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">t</span>
                          </div>
                          <button onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))} className="h-9 w-9 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center" title="Reysni olib tashlash">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )
                    })}
                    <button onClick={() => addRow(inv)} className="ml-9 inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700 font-medium py-1">
                      <Plus className="w-4 h-4" /> Reys qo'shish
                    </button>
                  </div>

                  <div className="pt-3 border-t border-dashed border-slate-200">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[13px] font-medium text-slate-700 inline-flex flex-wrap items-center gap-1.5"><MapPin className="w-4 h-4 text-indigo-500" /> Tushirish manzili
                        {sug && <Badge className={SOURCE_BADGE[sug.source].cls}>{SOURCE_BADGE[sug.source].label}</Badge>}
                        {cur && !cur.rayonCode && <span className="text-xs font-normal text-amber-600">— tumanni tanlang (keyingi safar o'zi chiqadi)</span>}
                        {cur && cur.rayonCode && (!cur.street?.trim() || !cur.house?.trim()) && <span className="text-xs font-normal text-amber-600">— elektron TTY uchun {!cur.street?.trim() ? "ko'cha" : 'uy raqami'} majburiy</span>}
                      </span>
                      {saved.length > 1 && (
                        <Select className="h-8 w-auto max-w-xs text-xs" value="" onChange={e => { const s = saved[Number(e.target.value)]; if (s) setAddr(a => ({ ...a, [inv.id]: { ...s } })) }}>
                          <option value="">Saqlangan manzillar ({saved.length})</option>
                          {saved.map((s, i) => <option key={i} value={i}>{s.street ? [s.street, s.house].filter(Boolean).join(', ') : s.addressText}</option>)}
                        </Select>
                      )}
                    </div>
                    <AddressPicker compact value={addr[inv.id] || emptyAddress()} onChange={a => setAddr(x => ({ ...x, [inv.id]: a }))} />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal open={!!confirm} onClose={() => setConfirm(null)} size="md" title={danger ? "Ikki marta ketishi mumkin" : 'Tekshirib oling'}
        footer={<><Button variant="ghost" onClick={() => setConfirm(null)}>Orqaga</Button><Button variant={danger ? 'danger' : 'primary'} disabled={danger && !noDup} onClick={acceptConfirm}>Baribir yaratish</Button></>}>
        <div className="space-y-4">
          {confirm?.sections.map(s => (
            <section key={s.code} className={cx('text-sm', s.danger && 'rounded-xl bg-rose-50 ring-1 ring-rose-200 p-3')}>
              <p className={cx('font-medium mb-1.5', s.danger ? 'text-rose-800' : 'text-slate-900')}>{s.title}</p>
              <ul className={cx('space-y-1 max-h-40 overflow-y-auto list-disc pl-5', s.danger ? 'text-rose-800' : 'text-slate-600')}>{s.details.map(d => <li key={d}>{d}</li>)}</ul>
              {s.danger && (
                <label className="mt-3 flex items-start gap-2 font-medium text-rose-900 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 accent-rose-600" checked={noDup} onChange={e => setNoDup(e.target.checked)} />
                  Bu TTY'lar Didox'da yo'qligini o'zim tekshirdim
                </label>
              )}
            </section>
          ))}
        </div>
      </Modal>
    </Modal>
  )
}
