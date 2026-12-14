import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calculator, Loader2, Plus, Trash2, Save, Printer, Download, FileInput, FolderOpen, FilePlus2 } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import SearchSelect from '../ui/SearchSelect'
import { Levy } from '../ui/LevyPanel'
import { openPrint, downloadFile, fmtMoney, fmtQty } from '../lib/docs'
import { formatDate } from '../../../lib/utils'

// Import bojxona kalkulyatori. Hisob SERVERDA (lib/customsCalc.ts) — bu sahifa faqat kiritma
// yig'adi va /import-calcs/preview natijasini ko'rsatadi (formula nusxasi yo'q).

interface Option { id: string; name: string }
interface ProductOption extends Option { sku: string; unit: string; weightKg?: string | number | null; levyRateId?: string | null }

interface CalcLine {
  productId: string; name: string; quantity: string; price: string
  unitWeightKg: string; dutyPct: string; levyRateId: string; levyPercent: string
}
interface OtherCost { label: string; amount: string }
interface CalcForm {
  title: string; warehouseId: string; invoiceNumber: string; notes: string
  currency: string; rate: string; freight: string
  dutyPct: string; excisePct: string; customsFeePct: string; vatPct: string; vatInCost: boolean; minWage: string
  lines: CalcLine[]; otherCosts: OtherCost[]
}
interface LineOut {
  goods: number; freight: number; customsValue: number; dutyPct: number; duty: number; excise: number; vat: number
  customsFee: number; levyBasisQty: number; levy: number; other: number; weightKg: number; total: number; unitCost: number
}
interface Totals {
  quantity: number; weightKg: number; goodsForeign: number; goods: number; freight: number; customsValue: number
  duty: number; excise: number; vat: number; customsFee: number; levy: number; other: number
  customsPayable: number; landed: number; extraPct: number; mixedRates: boolean
}
interface SavedRow { id: string; title: string; currency: string; totals: Totals; purchaseDocId: string | null; createdAt: string }

const EMPTY_LINE: CalcLine = { productId: '', name: '', quantity: '', price: '', unitWeightKg: '', dutyPct: '', levyRateId: '', levyPercent: '' }
const DEFAULTS_KEY = 'savdo_import_calc_defaults_v1'
const inp = 'px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600'

function freshForm(): CalcForm {
  let d: Partial<CalcForm> = {}
  try { d = JSON.parse(localStorage.getItem(DEFAULTS_KEY) || '{}') } catch { /* ignore */ }
  return {
    title: '', warehouseId: '', invoiceNumber: '', notes: '',
    currency: d.currency || 'USD', rate: d.rate || '', freight: '',
    dutyPct: d.dutyPct ?? '15', excisePct: d.excisePct ?? '0', customsFeePct: d.customsFeePct ?? '0.2',
    vatPct: d.vatPct ?? '12', vatInCost: d.vatInCost ?? false, minWage: d.minWage || '',
    lines: [{ ...EMPTY_LINE }], otherCosts: [],
  }
}

function toBody(f: CalcForm) {
  return {
    title: f.title, warehouseId: f.warehouseId, invoiceNumber: f.invoiceNumber, notes: f.notes,
    currency: f.currency, rate: f.rate, freight: f.freight,
    dutyPct: f.dutyPct, excisePct: f.excisePct, customsFeePct: f.customsFeePct, vatPct: f.vatPct,
    vatInCost: f.vatInCost, minWage: f.minWage,
    otherCosts: f.otherCosts.filter(c => c.label.trim() || Number(c.amount) > 0),
    lines: f.lines.map(l => ({
      productId: l.productId || null, name: l.name, quantity: l.quantity, price: l.price,
      unitWeightKg: l.unitWeightKg, dutyPct: l.dutyPct, levyRateId: l.levyRateId || null, levyPercent: l.levyPercent,
    })),
    form: f,
  }
}

function Chip({ label, value, hint, main }: { label: string; value: string; hint?: string; main?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${main ? 'bg-amber-800 border-amber-800 text-white' : 'bg-white border-gray-200'}`}>
      <p className={`text-[11px] uppercase tracking-wide ${main ? 'text-amber-100' : 'text-gray-400'}`}>{label}</p>
      <p className="text-base font-semibold savdo-num">{value}</p>
      {hint && <p className={`text-[11px] ${main ? 'text-amber-200' : 'text-gray-400'}`}>{hint}</p>}
    </div>
  )
}

export default function ImportCalcPage() {
  const navigate = useNavigate()
  const [f, setF] = useState<CalcForm>(freshForm)
  const [calcId, setCalcId] = useState<string | null>(null)
  const [products, setProducts] = useState<ProductOption[]>([])
  const [warehouses, setWarehouses] = useState<Option[]>([])
  const [levies, setLevies] = useState<Levy[]>([])
  const [result, setResult] = useState<{ lines: LineOut[]; totals: Totals } | null>(null)
  const [calcError, setCalcError] = useState('')
  const [calcBusy, setCalcBusy] = useState(false)
  const [busy, setBusy] = useState<'' | 'save' | 'print' | 'xlsx' | 'draft'>('')
  const [saved, setSaved] = useState<SavedRow[]>([])
  const reqSeq = useRef(0)

  const set = <K extends keyof CalcForm>(k: K, v: CalcForm[K]) => setF(s => ({ ...s, [k]: v }))
  const updLine = (i: number, p: Partial<CalcLine>) => setF(s => ({ ...s, lines: s.lines.map((l, idx) => idx === i ? { ...l, ...p } : l) }))
  const updCost = (i: number, p: Partial<OtherCost>) => setF(s => ({ ...s, otherCosts: s.otherCosts.map((c, idx) => idx === i ? { ...c, ...p } : c) }))

  const loadSaved = useCallback(() => {
    savdoApi.get('/import-calcs').then(r => setSaved(r.data.data ?? [])).catch(() => {})
  }, [])

  useEffect(() => {
    savdoApi.get('/products/options').then(r => setProducts(r.data.data ?? [])).catch(() => {})
    savdoApi.get('/warehouses/options').then(r => {
      const w: Option[] = r.data.data ?? []
      setWarehouses(w)
      if (w.length === 1) setF(s => (s.warehouseId ? s : { ...s, warehouseId: w[0].id }))
    }).catch(() => {})
    savdoApi.get('/levies').then(r => {
      setLevies(r.data.data.rates ?? [])
      const mw = r.data.data.minimumWage
      if (mw) setF(s => (s.minWage ? s : { ...s, minWage: String(mw) }))
    }).catch(() => {})
    loadSaved()
  }, [loadSaved])

  // Jonli hisob — serverdagi yagona formula (300 ms kechikish bilan)
  const bodyKey = useMemo(() => JSON.stringify({ ...toBody(f), form: undefined, title: '', notes: '', invoiceNumber: '' }), [f])
  useEffect(() => {
    const filled = f.lines.some(l => Number(l.quantity) > 0)
    if (!filled) { setResult(null); setCalcError(''); return }
    const seq = ++reqSeq.current
    const t = setTimeout(() => {
      setCalcBusy(true)
      savdoApi.post('/import-calcs/preview', JSON.parse(bodyKey))
        .then(r => { if (seq === reqSeq.current) { setResult(r.data.data); setCalcError('') } })
        .catch(err => { if (seq === reqSeq.current) { setResult(null); setCalcError(err?.response?.data?.error || 'Hisoblab bo\'lmadi') } })
        .finally(() => { if (seq === reqSeq.current) setCalcBusy(false) })
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey])

  // Natija qatorlari faqat miqdori bor qatorlarga mos keladi
  const outByLine = useMemo(() => {
    const map = new Map<number, LineOut>()
    if (!result) return map
    let k = 0
    f.lines.forEach((l, i) => { if (Number(l.quantity) > 0) { const o = result.lines[k++]; if (o) map.set(i, o) } })
    return map
  }, [result, f.lines])

  function pickProduct(i: number, id: string) {
    const p = products.find(x => x.id === id)
    const levyOk = p?.levyRateId && levies.some(v => v.id === p.levyRateId && v.isActive)
    updLine(i, {
      productId: id, name: p?.name || '',
      ...(p?.weightKg ? { unitWeightKg: String(Number(p.weightKg)) } : {}),
      ...(levyOk ? { levyRateId: p!.levyRateId!, levyPercent: '' } : {}),
    })
  }

  function rememberDefaults() {
    try {
      const { currency, rate, dutyPct, excisePct, customsFeePct, vatPct, vatInCost, minWage } = f
      localStorage.setItem(DEFAULTS_KEY, JSON.stringify({ currency, rate, dutyPct, excisePct, customsFeePct, vatPct, vatInCost, minWage }))
    } catch { /* ignore */ }
  }

  async function save(silent = false): Promise<string | null> {
    if (calcError) { toast.error(calcError); return null }
    if (!result) { toast.error('Avval miqdor va narxni kiriting'); return null }
    try {
      const body = toBody(f)
      const r = calcId ? await savdoApi.put(`/import-calcs/${calcId}`, body) : await savdoApi.post('/import-calcs', body)
      const id = r.data.data.id as string
      setCalcId(id)
      if (!f.title) set('title', r.data.data.title)
      rememberDefaults()
      loadSaved()
      if (!silent) toast.success('Hisob saqlandi')
      return id
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Saqlab bo\'lmadi')
      return null
    }
  }

  async function run(kind: 'save' | 'print' | 'xlsx' | 'draft') {
    setBusy(kind)
    try {
      const id = await save(kind !== 'save')
      if (!id) return
      if (kind === 'print') await openPrint(`/import-calcs/${id}/print`)
      if (kind === 'xlsx') await downloadFile(`/import-calcs/${id}/export.xlsx`, `bojxona-hisobi.xlsx`)
      if (kind === 'draft') {
        if (!f.warehouseId) { toast.error('Omborni tanlang'); return }
        if (result?.totals.mixedRates && !window.confirm(
          "Qatorlarda boj foizi har xil. Kirim hujjatida bojxona xarajati qatorlarga qiymat bo'yicha bo'linadi — jami summa to'g'ri, lekin har qator tannarxi biroz farq qiladi. Davom etamizmi?",
        )) return
        const r = await savdoApi.post(`/import-calcs/${id}/to-draft`, { warehouseId: f.warehouseId })
        const d = r.data.data
        toast.success(d.skipped ? `Qoralama yaratildi. Katalogda yo'q ${d.skipped} ta qator o'tkazilmadi` : 'Import kirim qoralamasi yaratildi — tekshirib, kirim qiling', { duration: 6000 })
        loadSaved()
        navigate(`/savdo/purchase-docs?draft=${d.docId}`)
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Xato yuz berdi')
    } finally { setBusy('') }
  }

  async function openSaved(id: string) {
    try {
      const d = (await savdoApi.get(`/import-calcs/${id}`)).data.data
      const form = d.payload?.form as CalcForm | undefined
      if (!form) { toast.error('Bu hisobni ochib bo\'lmadi'); return }
      setF({ ...freshForm(), ...form, title: d.title })
      setCalcId(id)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch { toast.error('Hisobni yuklab bo\'lmadi') }
  }

  async function removeSaved(row: SavedRow) {
    if (!window.confirm(`"${row.title}" hisobini o'chirasizmi? (Yaratilgan kirim qoralamasiga tegilmaydi)`)) return
    try {
      await savdoApi.delete(`/import-calcs/${row.id}`)
      if (row.id === calcId) { setCalcId(null) }
      loadSaved()
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Xato yuz berdi') }
  }

  function newCalc() {
    setF(s => ({ ...freshForm(), warehouseId: s.warehouseId, minWage: s.minWage }))
    setCalcId(null)
  }

  const t = result?.totals
  const isUzs = f.currency.trim().toUpperCase() === 'UZS'
  const cur = f.currency.trim().toUpperCase() || '—'

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex items-start justify-between mb-5 gap-3 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-800">Bojxona kalkulyatori</h1>
          <p className="text-sm text-gray-500">Miqdor, narx va kursni kiriting — boj (%), QQS, yig'im, utilizatsiya (kg) va to'liq tannarx o'zi hisoblanadi</p>
        </div>
        <button onClick={newCalc} className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 text-sm font-medium">
          <FilePlus2 className="w-4 h-4" /> Yangi hisob
        </button>
      </div>

      {/* ── Umumiy stavkalar (oxirgi ishlatilgani eslab qolinadi) ── */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 items-end">
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Valyuta</label>
          <input className={`${inp} w-full uppercase`} maxLength={8} value={f.currency} onChange={e => set('currency', e.target.value)} /></div>
        {!isUzs && (
          <div><label className="block text-xs font-medium text-gray-600 mb-1">Kurs (1 {cur} = so'm)</label>
            <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.rate} onChange={e => set('rate', e.target.value)} placeholder="12 800" /></div>
        )}
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Boj, %</label>
          <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.dutyPct} onChange={e => set('dutyPct', e.target.value)} /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Aksiz, %</label>
          <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.excisePct} onChange={e => set('excisePct', e.target.value)} /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Rasmiylashtirish yig'imi, %</label>
          <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.customsFeePct} onChange={e => set('customsFeePct', e.target.value)} /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">QQS, %</label>
          <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.vatPct} onChange={e => set('vatPct', e.target.value)} /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Eng kam oylik, so'm</label>
          <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.minWage} onChange={e => set('minWage', e.target.value)} /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Chegaragacha transport, {cur}</label>
          <input type="number" min="0" step="any" className={`${inp} w-full`} value={f.freight} onChange={e => set('freight', e.target.value)} placeholder="0" /></div>
        <label className="col-span-2 md:col-span-4 lg:col-span-8 flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={f.vatInCost} onChange={e => set('vatInCost', e.target.checked)} className="w-4 h-4 accent-amber-700" />
          Import QQS tannarxga qo'shilsin
          <span className="text-xs text-gray-400">(QQS to'lovchi bo'lsangiz belgilamang — QQS hisobga olinadi va qaytariladi)</span>
        </label>
      </div>

      {/* ── Tovarlar ── */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-gray-800">Tovarlar</p>
          {calcBusy && <Loader2 className="w-4 h-4 animate-spin text-amber-700" />}
        </div>
        <div className="hidden lg:grid grid-cols-12 gap-2 text-[11px] text-gray-400 uppercase px-1">
          <span className="col-span-3">Mahsulot</span><span>Miqdor</span><span>Narx, {cur}</span><span>kg / birlik</span>
          <span>Boj %</span><span className="col-span-2">Utilizatsiya</span><span className="col-span-2 text-right">Natija</span><span />
        </div>
        {f.lines.map((l, i) => {
          const o = outByLine.get(i)
          const lv = levies.find(v => v.id === l.levyRateId)
          return (
            <div key={i} className="grid grid-cols-2 lg:grid-cols-12 gap-2 items-center border-b border-gray-100 pb-2 last:border-0">
              <div className="col-span-2 lg:col-span-3">
                <SearchSelect options={products.map(p => ({ id: p.id, label: p.name, sublabel: p.sku }))}
                  value={l.productId} onChange={id => pickProduct(i, id)} placeholder="Mahsulot..." />
              </div>
              <input type="number" min="0" step="any" placeholder="Miqdor" className={inp} value={l.quantity} onChange={e => updLine(i, { quantity: e.target.value })} />
              <input type="number" min="0" step="any" placeholder={`Narx, ${cur}`} className={inp} value={l.price} onChange={e => updLine(i, { price: e.target.value })} />
              <input type="number" min="0" step="any" placeholder="kg" className={inp} value={l.unitWeightKg} onChange={e => updLine(i, { unitWeightKg: e.target.value })} title="Bir birlik og'irligi, kg" />
              <input type="number" min="0" step="any" placeholder={f.dutyPct || '0'} className={inp} value={l.dutyPct} onChange={e => updLine(i, { dutyPct: e.target.value })} title="Bo'sh — umumiy boj foizi" />
              <div className="col-span-2 flex gap-1">
                <select className={`${inp} flex-1 min-w-0`} value={l.levyRateId} onChange={e => updLine(i, { levyRateId: e.target.value, levyPercent: '' })}>
                  <option value="">— yo'q —</option>
                  {levies.filter(v => v.isActive || v.id === l.levyRateId).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
                {lv && (
                  <input type="number" min="0" step="any" className={`${inp} w-16`} value={l.levyPercent} placeholder={String(lv.percent)}
                    title="Eng kam oylikdan foiz (bo'sh — standart)" onChange={e => updLine(i, { levyPercent: e.target.value })} />
                )}
              </div>
              <div className="col-span-1 lg:col-span-2 text-right text-xs text-gray-500 savdo-num leading-tight">
                {o ? (<>
                  <div>boj {fmtMoney(o.duty)} · QQS {fmtMoney(o.vat)}</div>
                  {o.levy > 0 && <div>utiliz. {fmtQty(o.levyBasisQty)} {lv?.basis === 'per_unit' ? 'dona' : 'kg'} = {fmtMoney(o.levy)}</div>}
                  <div>birlik: <b className="text-gray-800">{fmtMoney(o.unitCost)}</b></div>
                </>) : '—'}
              </div>
              <div className="text-right">
                {f.lines.length > 1 && (
                  <button type="button" onClick={() => setF(s => ({ ...s, lines: s.lines.filter((_, idx) => idx !== i) }))} className="p-2 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                )}
              </div>
            </div>
          )
        })}
        <button type="button" onClick={() => setF(s => ({ ...s, lines: [...s.lines, { ...EMPTY_LINE }] }))} className="text-sm text-amber-700 font-medium">+ Qator qo'shish</button>
        {levies.length === 0 && (
          <p className="text-xs text-gray-400">Utilizatsiya turlari "Import kirim" sahifasidagi "Yig'imlar" bo'limida sozlanadi (eng kam oylikdan %, kg yoki dona uchun).</p>
        )}
      </div>

      {/* ── Boshqa xarajatlar ── */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 space-y-2">
        <p className="text-sm font-semibold text-gray-800">Boshqa xarajatlar <span className="text-xs font-normal text-gray-400">(so'mda: deklarant, sertifikat, ichki transport ... — qiymat bo'yicha bo'linadi)</span></p>
        <datalist id="calc-cost-presets">{['Deklarant xizmati', 'Sertifikat', 'Ichki transport', 'Ekspeditor', "Sug'urta", 'Bank komissiyasi', 'Yuklash-tushirish', 'Bojxona omborida saqlash'].map(p => <option key={p} value={p} />)}</datalist>
        {f.otherCosts.map((c, i) => (
          <div key={i} className="flex gap-2 items-center">
            <input list="calc-cost-presets" className={`${inp} flex-1`} placeholder="Nomi" value={c.label} onChange={e => updCost(i, { label: e.target.value })} />
            <input type="number" min="0" step="any" className={`${inp} w-40`} placeholder="so'm" value={c.amount} onChange={e => updCost(i, { amount: e.target.value })} />
            <button type="button" onClick={() => setF(s => ({ ...s, otherCosts: s.otherCosts.filter((_, idx) => idx !== i) }))} className="p-2 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => setF(s => ({ ...s, otherCosts: [...s.otherCosts, { label: '', amount: '' }] }))}
          className="inline-flex items-center gap-1 text-sm text-amber-700 font-medium"><Plus className="w-3.5 h-3.5" /> Qo'shish</button>
      </div>

      {/* ── Natija ── */}
      {calcError && <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{calcError}</p>}
      {t && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
          <Chip label="Tovar qiymati" value={`${fmtMoney(t.goods)} so'm`} hint={isUzs ? undefined : `${t.goodsForeign.toLocaleString('ru-RU')} ${cur}`} />
          <Chip label="Bojxona qiymati" value={`${fmtMoney(t.customsValue)} so'm`} hint={t.freight ? `transport bilan` : undefined} />
          <Chip label="Boj + aksiz" value={`${fmtMoney(t.duty + t.excise)} so'm`} />
          <Chip label="Import QQS" value={`${fmtMoney(t.vat)} so'm`} hint={f.vatInCost ? 'tannarxda' : 'qaytariladi'} />
          <Chip label="Utilizatsiya + yig'im" value={`${fmtMoney(t.levy + t.customsFee)} so'm`} hint={t.weightKg ? `${fmtQty(t.weightKg)} kg` : undefined} />
          <Chip label="Bojxonaga to'lanadi" value={`${fmtMoney(t.customsPayable)} so'm`} />
          <div className="col-span-2 md:col-span-3 lg:col-span-6">
            <Chip main label="To'liq tannarx" value={`${fmtMoney(t.landed)} so'm`} hint={`tovar qiymatining +${t.extraPct}% · ${fmtQty(t.quantity)} birlik`} />
          </div>
        </div>
      )}

      {/* ── Saqlash / chop / Excel / kirimga ── */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-6 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <div className="md:col-span-2"><label className="block text-xs font-medium text-gray-600 mb-1">Hisob nomi</label>
          <input className={`${inp} w-full`} value={f.title} onChange={e => set('title', e.target.value)} placeholder="Masalan: Xitoy shina partiyasi — dekabr" /></div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Invoys №</label>
          <input className={`${inp} w-full`} value={f.invoiceNumber} onChange={e => set('invoiceNumber', e.target.value)} /></div>
        {warehouses.length > 1 ? (
          <div><label className="block text-xs font-medium text-gray-600 mb-1">Ombor (kirim uchun)</label>
            <select className={`${inp} w-full`} value={f.warehouseId} onChange={e => set('warehouseId', e.target.value)}>
              <option value="">Tanlang...</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select></div>
        ) : <div />}
        <div className="md:col-span-4 flex gap-2 flex-wrap">
          <button onClick={() => run('save')} disabled={busy !== '' || !result} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-sm font-medium">
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {calcId ? 'Saqlash (yangilash)' : 'Saqlash'}
          </button>
          <button onClick={() => run('print')} disabled={busy !== '' || !result} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 text-sm font-medium">
            {busy === 'print' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} Chop etish
          </button>
          <button onClick={() => run('xlsx')} disabled={busy !== '' || !result} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 text-sm font-medium">
            {busy === 'xlsx' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Excel
          </button>
          <button onClick={() => run('draft')} disabled={busy !== '' || !result} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-sm font-medium ml-auto">
            {busy === 'draft' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileInput className="w-4 h-4" />} Import kirimga o'tkazish
          </button>
        </div>
      </div>

      {/* ── Saqlangan hisoblar ── */}
      <h2 className="text-sm font-semibold text-gray-800 mb-2">Saqlangan hisoblar</h2>
      {saved.length === 0 ? (
        <div className="text-center py-8 text-sm text-gray-400 bg-white border border-gray-200 rounded-xl">
          <Calculator className="w-8 h-8 mx-auto mb-2 text-gray-300" />Hali saqlangan hisob yo'q
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Nomi</th>
                <th className="text-left px-4 py-2.5 font-medium">Sana</th>
                <th className="text-right px-4 py-2.5 font-medium">Miqdor</th>
                <th className="text-right px-4 py-2.5 font-medium">Bojxonaga</th>
                <th className="text-right px-4 py-2.5 font-medium">To'liq tannarx</th>
                <th className="text-left px-4 py-2.5 font-medium">Kirim</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {saved.map(r => (
                <tr key={r.id} className={r.id === calcId ? 'bg-amber-50/50' : 'hover:bg-gray-50'}>
                  <td className="px-4 py-2.5 font-medium text-gray-800">{r.title}</td>
                  <td className="px-4 py-2.5 text-gray-500 savdo-num">{formatDate(r.createdAt)}</td>
                  <td className="px-4 py-2.5 text-right savdo-num">{fmtQty(r.totals?.quantity)}</td>
                  <td className="px-4 py-2.5 text-right savdo-num">{fmtMoney(r.totals?.customsPayable)}</td>
                  <td className="px-4 py-2.5 text-right savdo-num font-medium">{fmtMoney(r.totals?.landed)}</td>
                  <td className="px-4 py-2.5 text-xs">{r.purchaseDocId ? <span className="px-2 py-0.5 rounded-full bg-green-50 text-green-700">qoralama yaratilgan</span> : <span className="text-gray-400">—</span>}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button onClick={() => openSaved(r.id)} className="inline-flex items-center gap-1 text-xs text-amber-700 font-medium mr-3"><FolderOpen className="w-3.5 h-3.5" /> Ochish</button>
                    <button onClick={() => openPrint(`/import-calcs/${r.id}/print`)} className="text-gray-400 hover:text-gray-700 mr-2" title="Chop etish"><Printer className="w-4 h-4 inline" /></button>
                    <button onClick={() => downloadFile(`/import-calcs/${r.id}/export.xlsx`, 'bojxona-hisobi.xlsx')} className="text-gray-400 hover:text-gray-700 mr-2" title="Excel"><Download className="w-4 h-4 inline" /></button>
                    <button onClick={() => removeSaved(r)} className="text-gray-400 hover:text-red-600" title="O'chirish"><Trash2 className="w-4 h-4 inline" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
