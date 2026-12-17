import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Users, Plus, Search, MapPin, Pencil, Trash2, Sparkles, CheckCircle2, AlertTriangle, Wand2, Check, FileText, Building2 } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { regionName, districtName, fmtDay } from '../lib/format'
import { Card, PageHeader, Button, Input, Field, Modal, Empty, Spinner, Confirm, Badge, Stat, Segmented } from '../ui/kit'
import AddressPicker, { Address, emptyAddress } from '../ui/AddressPicker'
import { useBuxCan } from '../BuxApp'

type Src = 'soliq' | 'elex' | 'manual' | 'ettn' | 'invoice' | 'import'
interface CAddress extends Address { verified?: boolean; src?: Src }
interface Details { legalAddress?: string; director?: string; accountant?: string; phone?: string; account?: string; mfo?: string; vatCode?: string }
type Issue = 'none' | 'bad-code' | 'no-district' | 'no-street' | 'no-house' | 'guess'
interface Customer {
  id: string; tin: string; name: string; addresses: CAddress[]; source: string; details: Details
  addressOk: boolean; addressIssue: Issue | null; invoiceCount: number; lastInvoiceDate: string | null
}
interface ListResp { data: Customer[]; counts: { all: number; ok: number; check: number }; soliq: boolean }
type Tab = 'all' | 'ok' | 'check'

const ISSUE: Record<Issue, string> = {
  none: "Manzil yo'q",
  'bad-code': "Viloyat/tuman kodi noto'g'ri",
  'no-district': 'Tuman aniqlanmagan',
  'no-street': "Ko'cha yo'q",
  'no-house': "Uy raqami yo'q",
  guess: 'Faktura matnidan taxmin',
}
const SRC: Record<Src, string> = { soliq: 'Soliq bazasi', elex: 'ELEX fakturasi', manual: "Qo'lda tasdiqlangan", ettn: 'ETTN’da ishlatilgan', invoice: 'Faktura matni', import: 'Import' }
const DETAIL_FIELDS: { key: keyof Details; label: string; wide?: boolean }[] = [
  { key: 'director', label: 'Rahbar' }, { key: 'accountant', label: 'Bosh hisobchi' }, { key: 'phone', label: 'Telefon' },
  { key: 'vatCode', label: 'QQS kodi' }, { key: 'account', label: 'Hisob raqami (Х/Р)' }, { key: 'mfo', label: 'MFO' },
  { key: 'legalAddress', label: 'Yuridik manzil (fakturadan)', wide: true },
]

const place = (a: Address) => [regionName(a.oblastCode), districtName(a.oblastCode, a.rayonCode)].filter(Boolean).join(', ')

export function AddressState({ ok, issue }: { ok: boolean; issue: Issue | null }) {
  return ok
    ? <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200"><CheckCircle2 className="w-3 h-3" /> Aniq</Badge>
    : <Badge className="bg-amber-50 text-amber-700 ring-amber-200"><AlertTriangle className="w-3 h-3" /> {issue ? ISSUE[issue] : 'Tekshirish kerak'}</Badge>
}

export default function CustomersPage() {
  const qc = useQueryClient()
  const manage = useBuxCan()('ettn.manage')
  const [params, setParams] = useSearchParams()
  // TTY nazoratidan "Mijoz manzilini tuzatish" — ?q=<STIR>: qidiruv to'ldiriladi, bitta topilsa tahrirlash oynasi ochiladi
  const autoOpen = useRef(params.get('q') || '')
  const [q, setQ] = useState(params.get('q') || '')
  const [debounced, setDebounced] = useState(params.get('q') || '')
  const [tab, setTab] = useState<Tab>('all')
  const [edit, setEdit] = useState<Partial<Customer> | null>(null)
  const [del, setDel] = useState<Customer | null>(null)
  const [fixing, setFixing] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const { data: resp, isLoading } = useQuery<ListResp>({
    queryKey: ['bux', 'customers', debounced, tab],
    queryFn: async () => (await buxApi.get('/customers', { params: { q: debounced || undefined, status: tab === 'all' ? undefined : tab } })).data,
  })
  const rows = resp?.data || []
  const counts = resp?.counts || { all: 0, ok: 0, check: 0 }
  useEffect(() => {
    if (!autoOpen.current || !resp) return
    if (rows.length === 1 && debounced === autoOpen.current) setEdit(rows[0])
    autoOpen.current = ''
    setParams({}, { replace: true })
  }, [resp]) // eslint-disable-line
  const refresh = () => qc.invalidateQueries({ queryKey: ['bux', 'customers'] })

  async function doDelete() {
    try { await buxApi.delete(`/customers/${del!.id}`); toast.success("Mijoz o'chirildi"); setDel(null); refresh() }
    catch (err) { toast.error(errMsg(err)) }
  }
  async function autoFix() {
    setFixing(true)
    try {
      const { data } = await buxApi.post('/customers/auto-fix', {}, { timeout: 600_000 })
      if (!data.data.soliq && data.data.checked) toast("Soliq API ulanmagan — faqat fakturalar bo'yicha tekshirildi")
      toast.success(data.message, { duration: 6000 })
      refresh()
    } catch (err) { toast.error(errMsg(err)) } finally { setFixing(false) }
  }
  async function confirm(c: Customer) {
    setConfirming(c.id)
    try { await buxApi.post(`/customers/${c.id}/confirm-address`, { index: 0 }); toast.success('Manzil tasdiqlandi'); refresh() }
    catch (err) { toast.error(errMsg(err)); setEdit(c) } finally { setConfirming(null) }
  }

  return (
    <div className="bux-rise">
      <PageHeader title="Mijozlar" icon={<Users className="w-5 h-5" />}
        subtitle="Fakturadan avtomatik to'ladi: rekvizitlar va tushirish manzili. Manzili aniqlar ETTN'da tayyor turadi."
        actions={manage && <>
          <Button loading={fixing} onClick={autoFix} icon={<Wand2 className="w-4 h-4" />}
            title="Soliq bazasi va fakturalar bo'yicha: rasmiy nom (MCHJ, YaTT...), rahbar, QQS kodi va manzilni to'ldirish">Avtomatik to'g'rilash</Button>
          <Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setEdit({})}>Mijoz qo'shish</Button>
        </>} />

      <div className="grid sm:grid-cols-3 gap-4 mb-5">
        <Stat label="Jami mijozlar" value={counts.all} icon={<Users className="w-5 h-5" />} />
        <Stat label="Manzili aniq" value={counts.ok} tone="emerald" icon={<CheckCircle2 className="w-5 h-5" />} hint="ETTN'da avtomatik ishlatiladi" />
        <Stat label="Tekshirish kerak" value={counts.check} tone="amber" icon={<AlertTriangle className="w-5 h-5" />}
          hint={counts.check ? (resp?.soliq ? "«Avtomatik to'g'rilash»ni bosing" : "Soliq API ulanmagan — qo'lda tekshiring") : 'Hammasi joyida'} />
      </div>

      <Card>
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-3 justify-between">
          <Segmented<Tab> value={tab} onChange={setTab} options={[
            { value: 'all', label: <>Hammasi <span className="text-slate-400 tabular-nums">{counts.all}</span></> },
            { value: 'ok', label: <>Manzili aniq <span className="text-emerald-600 tabular-nums">{counts.ok}</span></> },
            { value: 'check', label: <>Tekshirish kerak <span className="text-amber-600 tabular-nums">{counts.check}</span></> },
          ]} />
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Nomi yoki STIR…" className="pl-9" />
          </div>
        </div>
        {isLoading ? <Spinner /> : rows.length === 0 ? (
          <Empty icon={<Users className="w-6 h-6" />}
            title={debounced ? 'Topilmadi' : tab === 'check' ? "Tekshirish kerak bo'lgan mijoz yo'q" : tab === 'ok' ? "Manzili aniq mijoz hali yo'q" : "Mijozlar hali yo'q"}
            text="Faktura yuklanganda xaridorlar shu yerga rekvizitlari bilan avtomatik qo'shiladi." />
        ) : (
          <div className="overflow-x-auto">
            <table className="bux-table w-full text-sm min-w-[820px]">
              <thead><tr><th>Mijoz</th><th>Tushirish manzili</th><th className="w-36">Fakturalar</th><th className="w-32" /></tr></thead>
              <tbody>
                {rows.map(c => {
                  const a = c.addresses[0]
                  return (
                    <tr key={c.id} className="group cursor-pointer" onClick={() => setEdit(c)}>
                      <td className="max-w-[300px]">
                        <p className="font-medium text-slate-900 truncate">{c.name}</p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          STIR {c.tin}{c.details?.director ? <span className="text-slate-400"> · {c.details.director}</span> : null}
                        </p>
                      </td>
                      <td className="max-w-[380px]">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <AddressState ok={c.addressOk} issue={c.addressIssue} />
                          {a?.src && <span className="text-[11px] text-slate-400">{SRC[a.src]}</span>}
                        </div>
                        {a ? (
                          <p className="text-slate-600 flex items-start gap-1.5"><MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                            <span className="min-w-0"><span className="text-slate-800">{a.street ? [a.street, a.house].filter(Boolean).join(', ') : a.addressText}</span> <span className="text-xs text-slate-400">· {place(a) || '—'}</span></span>
                          </p>
                        ) : c.details?.legalAddress ? <p className="text-xs text-slate-400 truncate">Fakturada: {c.details.legalAddress}</p> : null}
                        {c.addresses.length > 1 && <p className="text-xs text-slate-400 pl-5">yana {c.addresses.length - 1} ta manzil</p>}
                      </td>
                      <td>
                        <p className="tabular-nums text-slate-700">{c.invoiceCount} ta</p>
                        {c.lastInvoiceDate && <p className="text-xs text-slate-400">oxirgi {fmtDay(c.lastInvoiceDate)}</p>}
                      </td>
                      <td className="text-right" onClick={e => e.stopPropagation()}>
                        {manage && <div className="flex justify-end items-center gap-1">
                          {c.addressIssue === 'guess' && (
                            <Button size="sm" loading={confirming === c.id} onClick={() => confirm(c)} icon={<Check className="w-3.5 h-3.5" />} title="Manzil to'g'ri — tasdiqlash">Tasdiqlash</Button>
                          )}
                          <button onClick={() => setEdit(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 opacity-60 group-hover:opacity-100"><Pencil className="w-4 h-4" /></button>
                          <button onClick={() => setDel(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 opacity-60 group-hover:opacity-100"><Trash2 className="w-4 h-4" /></button>
                        </div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {edit && <CustomerModal customer={edit} readOnly={!manage} onClose={() => setEdit(null)} />}
      <Confirm open={!!del} danger title="Mijozni o'chirish" confirmText="O'chirish" onClose={() => setDel(null)} onConfirm={doDelete}
        text={<><b>{del?.name}</b> va uning saqlangan manzillari o'chiriladi. Fakturalar va reyslar tarixiga ta'sir qilmaydi.</>} />
    </div>
  )
}

function CustomerModal({ customer, readOnly, onClose }: { customer: Partial<Customer>; readOnly?: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [tin, setTin] = useState(customer.tin || '')
  const [name, setName] = useState(customer.name || '')
  const [details, setDetails] = useState<Details>({ ...(customer.details || {}) })
  const [addresses, setAddresses] = useState<CAddress[]>(customer.addresses?.length ? customer.addresses.map(a => ({ ...a })) : [emptyAddress()])
  const [saving, setSaving] = useState(false)
  const [looking, setLooking] = useState(false)

  async function lookup() {
    setLooking(true)
    try {
      const { data } = await buxApi.get(`/customers/lookup/${tin}`)
      const s = data.data.soliq
      if (!data.data.configured) toast("Soliq API ulanmagan — Sozlamalar bo'limida kiriting")
      else if (!s) toast('Soliq bazasida topilmadi')
      else {
        setName(s.name)
        if (s.director) setDetails(d => ({ ...d, director: d.director || s.director }))
        if (s.address && !addresses.some(a => a.addressText)) setAddresses([{ addressText: s.address, oblastCode: s.oblastCode, rayonCode: s.rayonCode, verified: s.exact !== false ? undefined : false, src: 'soliq' }])
        toast.success('Soliq bazasidan topildi')
      }
    } catch (err) { toast.error(errMsg(err)) } finally { setLooking(false) }
  }

  async function save() {
    setSaving(true)
    try {
      const body = { tin, name, details, addresses: addresses.filter(a => a.addressText.trim()) }
      if (customer.id) await buxApi.put(`/customers/${customer.id}`, body)
      else await buxApi.post('/customers', body)
      toast.success('Saqlandi'); qc.invalidateQueries({ queryKey: ['bux', 'customers'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title={customer.id ? customer.name : 'Yangi mijoz'}
      subtitle={customer.id ? <>{customer.invoiceCount || 0} ta faktura{customer.lastInvoiceDate ? ` · oxirgisi ${fmtDay(customer.lastInvoiceDate)}` : ''}</> : undefined}
      footer={readOnly ? <Button onClick={onClose}>Yopish</Button> : <><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} onClick={save}>Saqlash</Button></>}>
      <fieldset disabled={readOnly} className="contents">
        <div className="grid sm:grid-cols-[200px_1fr] gap-4">
          <Field label="STIR">
            <div className="flex gap-2">
              <Input value={tin} onChange={e => setTin(e.target.value.replace(/\D/g, '').slice(0, 14))} inputMode="numeric" className="tabular-nums" />
              <Button loading={looking} onClick={lookup} title="Soliq bazasidan qidirish" icon={<Search className="w-4 h-4" />} disabled={tin.length !== 9 && tin.length !== 14} />
            </div>
          </Field>
          <Field label="Nomi"><Input value={name} onChange={e => setName(e.target.value)} /></Field>
        </div>

        <div className="mt-6">
          <p className="text-sm font-semibold text-slate-800 mb-1 flex items-center gap-1.5"><MapPin className="w-4 h-4 text-slate-400" /> Tushirish manzillari</p>
          <p className="text-xs text-slate-500 mb-3">Elektron TTY uchun 4 ta maydon majburiy: viloyat, tuman, ko'cha, uy. Birinchisi ETTN'da standart; o'zgartirsangiz — tasdiqlangan hisoblanadi.</p>
          <div className="space-y-3">
            {addresses.map((a, i) => (
              <div key={i} className="p-3 rounded-xl ring-1 ring-slate-200 bg-slate-50/50">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span className="text-xs font-medium text-slate-500 flex items-center gap-2">
                    {i === 0 ? 'Asosiy manzil' : `${i + 1}-manzil`}
                    {a.addressText && (a.verified === false
                      ? <Badge className="bg-amber-50 text-amber-700 ring-amber-200"><AlertTriangle className="w-3 h-3" /> taxmin — tekshiring</Badge>
                      : <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200"><CheckCircle2 className="w-3 h-3" /> {a.src ? SRC[a.src] : 'tasdiqlangan'}</Badge>)}
                  </span>
                  {!readOnly && addresses.length > 1 && <button onClick={() => setAddresses(xs => xs.filter((_, j) => j !== i))} className="text-xs text-rose-600 hover:underline">olib tashlash</button>}
                </div>
                <AddressPicker value={a} onChange={v => setAddresses(xs => xs.map((x, j) => (j === i ? { ...v, verified: undefined, src: 'manual' } : x)))} />
              </div>
            ))}
          </div>
          {!readOnly && <button onClick={() => setAddresses(xs => [...xs, emptyAddress()])} className="mt-3 inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700 font-medium"><Plus className="w-4 h-4" /> Manzil qo'shish</button>}
        </div>

        <div className="mt-6">
          <p className="text-sm font-semibold text-slate-800 mb-1 flex items-center gap-1.5"><Building2 className="w-4 h-4 text-slate-400" /> Rekvizitlar</p>
          <p className="text-xs text-slate-500 mb-3 flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Faktura va Soliq bazasidan avtomatik to'ladi</p>
          <div className="grid sm:grid-cols-3 gap-3">
            {DETAIL_FIELDS.map(f => (
              <Field key={f.key} label={f.label} className={f.wide ? 'sm:col-span-3' : ''}>
                <Input value={details[f.key] || ''} onChange={e => setDetails(d => ({ ...d, [f.key]: e.target.value }))} className={f.key === 'account' || f.key === 'mfo' || f.key === 'vatCode' ? 'tabular-nums' : ''} />
              </Field>
            ))}
          </div>
        </div>
      </fieldset>
      {customer.source === 'soliq' && <p className="mt-4 text-xs text-emerald-700 flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" /> Soliq bazasidan qo'shilgan</p>}
    </Modal>
  )
}
