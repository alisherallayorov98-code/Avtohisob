import { useState, useEffect, useCallback, useMemo } from 'react'
import { Plus, X, Trash2, Loader2, Save, Copy, Pencil, Sigma, RotateCcw } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import Pager from '../ui/Pager'
import RowMenu from '../ui/RowMenu'
import { fmtMoney, fmtQty } from '../lib/docs'
import { formatDate } from '../../../lib/utils'
import {
  CalcForm, FLine, FCost, BASE, COST_PRESETS, emptyCalc, emptyLine, emptyCost, liveCalc, toBody, fromRecord, norm,
} from '../lib/costCalc'

// Tannarx kalkulyatori — import qilinadigan tovarning TAXMINIY tannarxi.
// Omborga hech narsa kirmaydi. Hamma narsa qo'lda: tovar, miqdor, narx, valyuta,
// kurslar va xarajatlar. Saqlab qo'yib, keyin qaytib ochish yoki nusxa olish mumkin.

interface Row { id: string; name: string; notes: string | null; totalCost: string; totalQty: string; updatedAt: string }
interface Session { key: number; id: string | null; initial: CalcForm }

const inp = 'px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600'
const STORE_KEY = 'savdo_cost_calc_v1'
const fmtCur = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function CostCalcPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 })
  const [q, setQ] = useState('')
  const [session, setSession] = useState<Session | null>(null)

  const fetchRows = useCallback(() => {
    setLoading(true)
    savdoApi.get('/cost-calcs', { params: { page, ...(q.trim() && { q: q.trim() }) } })
      .then(res => { setRows(res.data.data); setMeta(res.data.meta) })
      .catch(() => toast.error("Hisob-kitoblarni yuklab bo'lmadi"))
      .finally(() => setLoading(false))
  }, [page, q])

  useEffect(() => { const t = setTimeout(fetchRows, 250); return () => clearTimeout(t) }, [fetchRows])

  async function openSaved(id: string, copy: boolean) {
    try {
      const res = await savdoApi.get(`/cost-calcs/${id}`)
      const f = fromRecord(res.data.data)
      if (copy) f.name = `${f.name} (nusxa)`
      setSession({ key: Date.now(), id: copy ? null : id, initial: f })
    } catch { toast.error("Hisob-kitobni ochib bo'lmadi") }
  }

  async function remove(r: Row) {
    if (!window.confirm(`"${r.name}" hisob-kitobini o'chirasizmi?`)) return
    try { await savdoApi.delete(`/cost-calcs/${r.id}`); toast.success("O'chirildi"); fetchRows() }
    catch (err: any) { toast.error(err?.response?.data?.error || 'Xato yuz berdi') }
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex items-center justify-between mb-5 gap-3 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-800">Tannarx kalkulyatori</h1>
          <p className="text-sm text-gray-500">Import tovarning taxminiy tannarxi: narx + valyuta kursi + xarajatlar. Omborga ta'sir qilmaydi.</p>
        </div>
        <button onClick={() => setSession(session ? null : { key: Date.now(), id: null, initial: emptyCalc() })}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-sm font-medium">
          {session ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {session ? 'Yopish' : 'Yangi hisob-kitob'}
        </button>
      </div>

      {session && (
        <CalcEditor key={session.key} id={session.id} initial={session.initial}
          onSaved={id => { setSession(s => s ? { ...s, id } : s); fetchRows() }} onClose={() => setSession(null)} />
      )}

      <div className="mb-3">
        <input className={`${inp} w-full sm:w-72`} placeholder="Nomi bo'yicha qidirish..." value={q} onChange={e => { setQ(e.target.value); setPage(1) }} />
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-700" /></div>
      ) : rows.length === 0 ? (
        <div className="text-center py-10 text-sm text-gray-400"><Sigma className="w-8 h-8 mx-auto mb-2 text-gray-300" />Hali saqlangan hisob-kitob yo'q</div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Nomi</th>
                <th className="text-right px-4 py-2.5 font-medium">Miqdor</th>
                <th className="text-right px-4 py-2.5 font-medium">Jami tannarx, so'm</th>
                <th className="text-right px-4 py-2.5 font-medium">O'rtacha birlik</th>
                <th className="text-right px-4 py-2.5 font-medium">Amal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => {
                const qty = Number(r.totalQty) || 0
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5">
                      <button className="font-medium text-gray-800 hover:text-amber-700 text-left" onClick={() => openSaved(r.id, false)}>{r.name}</button>
                      <div className="text-xs text-gray-400 savdo-num">{formatDate(r.updatedAt)}{r.notes ? ` · ${r.notes}` : ''}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right savdo-num">{fmtQty(qty)}</td>
                    <td className="px-4 py-2.5 text-right savdo-num font-semibold text-gray-900">{fmtMoney(r.totalCost)}</td>
                    <td className="px-4 py-2.5 text-right savdo-num">{qty > 0 ? fmtMoney(Number(r.totalCost) / qty) : '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button title="Ochish" onClick={() => openSaved(r.id, false)} className="text-amber-700 hover:text-amber-800"><Pencil className="w-4 h-4" /></button>
                        <RowMenu items={[
                          { label: 'Nusxa olish (yangi narxlar bilan)', icon: <Copy className="w-4 h-4" />, onClick: () => openSaved(r.id, true) },
                          { label: "O'chirish", icon: <Trash2 className="w-4 h-4" />, danger: true, onClick: () => remove(r) },
                        ]} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} />
    </div>
  )
}

function CalcEditor({ id, initial, onSaved, onClose }: { id: string | null; initial: CalcForm; onSaved: (id: string) => void; onClose: () => void }) {
  const [f, setF] = useState<CalcForm>(initial)
  const [savedId, setSavedId] = useState<string | null>(id)
  const [busy, setBusy] = useState(false)
  const [restore, setRestore] = useState<CalcForm | null>(null)

  const set = <K extends keyof CalcForm>(k: K, v: CalcForm[K]) => setF(s => ({ ...s, [k]: v }))
  const updLine = (i: number, p: Partial<FLine>) => setF(s => ({ ...s, lines: s.lines.map((l, idx) => idx === i ? { ...l, ...p } : l) }))
  const updCost = (i: number, p: Partial<FCost>) => setF(s => ({ ...s, costs: s.costs.map((c, idx) => idx === i ? { ...c, ...p } : c) }))
  const updCur = (i: number, p: Partial<{ code: string; rate: string }>) =>
    setF(s => ({ ...s, currencies: s.currencies.map((c, idx) => idx === i ? { ...c, ...p } : c) }))

  // Yangi (saqlanmagan) forma brauzer yopilsa yo'qolmasin
  const isNew = !id
  useEffect(() => {
    if (!isNew) return
    try {
      const raw = localStorage.getItem(STORE_KEY)
      if (raw) { const p = JSON.parse(raw) as CalcForm; if (p?.lines?.some(l => l.name || l.price)) setRestore(p) }
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!isNew || savedId || restore) return
    const t = setTimeout(() => {
      try { if (f.lines.some(l => l.name || l.price)) localStorage.setItem(STORE_KEY, JSON.stringify(f)) } catch { /* ignore */ }
    }, 600)
    return () => clearTimeout(t)
  }, [f, isNew, savedId, restore])
  const clearStore = () => { try { localStorage.removeItem(STORE_KEY) } catch { /* ignore */ } }

  const curOptions = useMemo(() => {
    const codes = f.currencies.map(c => norm(c.code)).filter(c => c && c !== BASE)
    return [BASE, ...Array.from(new Set(codes))]
  }, [f.currencies])

  const res = useMemo(() => liveCalc(f), [f])
  const show = norm(f.showIn)
  const inShow = (uzs: number) => (res.showRate > 0 ? fmtCur(uzs / res.showRate) : '')

  async function save() {
    if (!f.name.trim()) { toast.error('Hisob-kitobga nom bering'); return }
    if (res.missingRates.length) { toast.error(`Kursni kiriting: ${res.missingRates.join(', ')}`); return }
    setBusy(true)
    try {
      const body = toBody(f)
      const r = savedId ? await savdoApi.put(`/cost-calcs/${savedId}`, body) : await savdoApi.post('/cost-calcs', body)
      const newId = r.data.data.id as string
      setSavedId(newId)
      clearStore()
      toast.success(savedId ? 'Yangilandi' : 'Saqlandi')
      onSaved(newId)
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Saqlab bo'lmadi", { duration: 6000 })
    } finally { setBusy(false) }
  }

  return (
    <div className="mb-6 p-4 bg-white border border-gray-200 rounded-xl space-y-4">
      {restore && (
        <div className="flex items-center gap-3 flex-wrap text-sm bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-blue-800">
          <RotateCcw className="w-4 h-4" /> Oxirgi saqlanmagan hisob-kitob topildi.
          <button type="button" className="font-medium underline" onClick={() => { setF(restore); setRestore(null) }}>Tiklash</button>
          <button type="button" className="underline text-blue-600" onClick={() => { clearStore(); setRestore(null) }}>Tashlab yuborish</button>
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-3">
        <div className="md:col-span-2"><label className="block text-xs font-medium text-gray-600 mb-1">Nomi</label>
          <input className={`${inp} w-full`} value={f.name} onChange={e => set('name', e.target.value)} placeholder="Masalan: Roadboss 315/80, dekabr partiyasi" /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Umumiy xarajatni taqsimlash</label>
          <select className={`${inp} w-full`} value={f.allocBy} onChange={e => set('allocBy', e.target.value as any)}>
            <option value="value">Qiymat bo'yicha</option><option value="quantity">Miqdor bo'yicha</option>
          </select></div>
      </div>

      {/* ── Valyuta kurslari ── */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-3 space-y-2">
        <p className="text-sm font-semibold text-gray-800">Valyuta kurslari <span className="text-[11px] font-normal text-gray-400">1 valyuta = necha so'm</span></p>
        <div className="flex flex-wrap gap-3 items-center">
          {f.currencies.map((c, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input className={`${inp} w-20 uppercase`} maxLength={8} value={c.code} placeholder="USD" onChange={e => updCur(i, { code: e.target.value })} />
              <span className="text-gray-400">=</span>
              <input type="number" min="0" step="any" className={`${inp} w-32`} value={c.rate} placeholder="12 800" onChange={e => updCur(i, { rate: e.target.value })} />
              <span className="text-xs text-gray-400">so'm</span>
              <button type="button" onClick={() => setF(s => ({ ...s, currencies: s.currencies.filter((_, idx) => idx !== i) }))} className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setF(s => ({ ...s, currencies: [...s.currencies, { code: '', rate: '' }] }))}
            className="inline-flex items-center gap-1 text-sm text-amber-700 font-medium"><Plus className="w-3.5 h-3.5" /> Valyuta</button>
        </div>
        {res.missingRates.length > 0 && <p className="text-xs text-red-600">Kurs kiritilmagan: {res.missingRates.join(', ')} — bu summalar hisobga kirmayapti</p>}
      </div>

      {/* ── Tovarlar ── */}
      <div className="space-y-2">
        <label className="block text-xs font-medium text-gray-600">Tovarlar</label>
        {f.lines.map((l, i) => {
          const pl = res.lines[i]
          return (
            <div key={i} className="flex gap-2 items-center flex-wrap">
              <input className={`${inp} flex-1 min-w-[12rem]`} placeholder="Tovar nomi (masalan 315/80 R22.5)" value={l.name} onChange={e => updLine(i, { name: e.target.value })} />
              <input type="number" min="0" step="any" placeholder="Miqdor" className={`${inp} w-24`} value={l.quantity} onChange={e => updLine(i, { quantity: e.target.value })} />
              <input type="number" min="0" step="any" placeholder="Birlik narxi" className={`${inp} w-28`} value={l.price} onChange={e => updLine(i, { price: e.target.value })} />
              <select className={`${inp} w-24`} value={norm(l.currency)} onChange={e => updLine(i, { currency: e.target.value })}>
                {curOptions.includes(norm(l.currency)) ? null : <option value={norm(l.currency)}>{norm(l.currency) || '—'}</option>}
                {curOptions.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <div className="w-52 text-right text-xs text-gray-500 savdo-num">
                tannarx: <b className="text-gray-800">{pl?.ok ? fmtMoney(pl.unitCost) : '—'}</b> so'm
                {pl?.ok && res.showRate > 0 && <div>≈ {inShow(pl.unitCost)} {show} / birlik</div>}
              </div>
              {f.lines.length > 1 && (
                <button type="button" onClick={() => setF(s => ({ ...s, lines: s.lines.filter((_, idx) => idx !== i) }))} className="p-2 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
              )}
            </div>
          )
        })}
        <button type="button" onClick={() => setF(s => ({ ...s, lines: [...s.lines, emptyLine(s.lines[s.lines.length - 1]?.currency || 'USD')] }))}
          className="text-sm text-amber-700 font-medium">+ Qator qo'shish</button>
      </div>

      {/* ── Xarajatlar ── */}
      <div className="rounded-xl border border-gray-200 bg-gray-50/50 p-3 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-gray-800">Xarajatlar</p>
            <p className="text-[11px] text-gray-400">transport, bojxona, QQS, sertifikat, deklarant ... — istalgan valyutada</p>
          </div>
          <p className="text-sm font-semibold savdo-num text-gray-800">{fmtMoney(res.costsTotal)}<span className="text-xs font-normal text-gray-400"> so'm</span></p>
        </div>
        <datalist id="cost-calc-presets">{COST_PRESETS.map(p => <option key={p} value={p} />)}</datalist>
        {f.costs.map((c, i) => (
          <div key={i} className="flex gap-2 items-center flex-wrap">
            <input list="cost-calc-presets" className={`${inp} flex-1 min-w-[10rem]`} placeholder="Nomi" value={c.label} onChange={e => updCost(i, { label: e.target.value })} />
            <select className={`${inp} w-40`} value={c.mode} onChange={e => updCost(i, { mode: e.target.value as any })}>
              <option value="total">Butun partiyaga</option><option value="per_unit">Har bir birlikka</option>
            </select>
            <input type="number" min="0" step="any" className={`${inp} w-32`} value={c.amount} placeholder={c.mode === 'per_unit' ? 'birlikka' : 'jami'} onChange={e => updCost(i, { amount: e.target.value })} />
            <select className={`${inp} w-24`} value={norm(c.currency)} onChange={e => updCost(i, { currency: e.target.value })}>
              {curOptions.includes(norm(c.currency)) ? null : <option value={norm(c.currency)}>{norm(c.currency) || '—'}</option>}
              {curOptions.map(x => <option key={x} value={x}>{x}</option>)}
            </select>
            <button type="button" onClick={() => setF(s => ({ ...s, costs: s.costs.filter((_, idx) => idx !== i) }))} className="p-2 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => setF(s => ({ ...s, costs: [...s.costs, emptyCost(BASE)] }))}
          className="inline-flex items-center gap-1 text-sm text-amber-700 font-medium"><Plus className="w-3.5 h-3.5" /> Xarajat qo'shish</button>
      </div>

      {/* ── Natija ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Stat label="Tovar qiymati" uzs={res.goodsTotal} alt={inShow(res.goodsTotal)} code={show} />
        <Stat label="Jami xarajat" uzs={res.costsTotal} alt={inShow(res.costsTotal)} code={show}
          hint={res.goodsTotal > 0 ? `tovar qiymatining ${Math.round((res.costsTotal / res.goodsTotal) * 1000) / 10}%` : undefined} />
        <Stat label="Umumiy tannarx" uzs={res.grandTotal} alt={inShow(res.grandTotal)} code={show} dark />
        <Stat label="O'rtacha birlik tannarx" uzs={res.totalQty > 0 ? res.grandTotal / res.totalQty : 0}
          alt={res.totalQty > 0 ? inShow(res.grandTotal / res.totalQty) : ''} code={show} hint={`${fmtQty(res.totalQty)} birlik`} />
      </div>

      <div className="grid md:grid-cols-3 gap-3 items-end">
        <div className="md:col-span-2"><label className="block text-xs font-medium text-gray-600 mb-1">Izoh</label>
          <input className={`${inp} w-full`} value={f.notes} onChange={e => set('notes', e.target.value)} /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Natijani qo'shimcha ko'rsatish</label>
          <select className={`${inp} w-full`} value={show || BASE} onChange={e => set('showIn', e.target.value)}>
            {curOptions.map(c => <option key={c} value={c}>{c === BASE ? "Faqat so'm" : c}</option>)}
          </select></div>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 bg-amber-700 hover:bg-amber-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {savedId ? 'Saqlash (yangilash)' : 'Saqlash'}
        </button>
        <span className="text-xs text-gray-400">Bu faqat hisob-kitob — ombor va mahsulotlar o'zgarmaydi</span>
        <button type="button" onClick={onClose} className="ml-auto px-3 py-2 text-sm text-gray-500 hover:text-gray-700">Yopish</button>
      </div>
    </div>
  )
}

function Stat({ label, uzs, alt, code, hint, dark }: { label: string; uzs: number; alt: string; code: string; hint?: string; dark?: boolean }) {
  return (
    <div className={`rounded-xl px-3 py-2.5 border ${dark ? 'bg-amber-800 border-amber-800 text-white' : 'bg-white border-gray-200'}`}>
      <p className={`text-[11px] uppercase tracking-wide ${dark ? 'text-amber-100' : 'text-gray-400'}`}>{label}</p>
      <p className={`text-base font-semibold savdo-num ${dark ? 'text-white' : 'text-gray-800'}`}>{fmtMoney(uzs)} <span className="text-xs font-normal opacity-70">so'm</span></p>
      {alt && <p className={`text-xs savdo-num ${dark ? 'text-amber-100' : 'text-gray-500'}`}>≈ {alt} {code}</p>}
      {hint && <p className={`text-[11px] ${dark ? 'text-amber-100' : 'text-gray-400'}`}>{hint}</p>}
    </div>
  )
}
