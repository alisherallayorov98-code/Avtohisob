import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Users, Plus, Search, MapPin, Pencil, Trash2, Sparkles } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { regionName, districtName } from '../lib/format'
import { Card, PageHeader, Button, Input, Field, Modal, Empty, Spinner, Confirm, Badge } from '../ui/kit'
import AddressPicker, { Address, emptyAddress } from '../ui/AddressPicker'
import { useBuxCan } from '../BuxApp'

interface Customer { id: string; tin: string; name: string; addresses: Address[]; source: string }

export default function CustomersPage() {
  const qc = useQueryClient()
  const manage = useBuxCan()('ettn.manage')
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [edit, setEdit] = useState<Partial<Customer> | null>(null)
  const [del, setDel] = useState<Customer | null>(null)
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const { data = [], isLoading } = useQuery<Customer[]>({
    queryKey: ['bux', 'customers', debounced],
    queryFn: async () => (await buxApi.get('/customers', { params: { q: debounced || undefined } })).data.data,
  })

  async function doDelete() {
    try { await buxApi.delete(`/customers/${del!.id}`); toast.success("Mijoz o'chirildi"); setDel(null); qc.invalidateQueries({ queryKey: ['bux', 'customers'] }) }
    catch (err) { toast.error(errMsg(err)) }
  }

  return (
    <div className="bux-rise">
      <PageHeader title="Mijozlar" icon={<Users className="w-5 h-5" />}
        subtitle="Xaridorlar va tushirish manzillari — ETTN'da avtomatik taklif qilinadi"
        actions={manage && <Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setEdit({})}>Mijoz qo'shish</Button>} />
      <Card>
        <div className="p-4 border-b border-slate-100">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Nomi yoki STIR…" className="pl-9" />
          </div>
        </div>
        {isLoading ? <Spinner /> : data.length === 0 ? (
          <Empty icon={<Users className="w-6 h-6" />} title={debounced ? 'Topilmadi' : "Mijozlar hali yo'q"} text="Faktura yuklanganda xaridorlar shu yerga avtomatik qo'shiladi." />
        ) : (
          <div className="overflow-x-auto">
            <table className="bux-table w-full text-sm min-w-[720px]">
              <thead><tr><th>Mijoz</th><th>STIR</th><th>Tushirish manzillari</th><th className="w-24" /></tr></thead>
              <tbody>
                {data.map(c => (
                  <tr key={c.id} className="group">
                    <td className="max-w-[320px]">
                      <p className="font-medium text-slate-900 truncate">{c.name}</p>
                      {c.source === 'soliq' && <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200 mt-1"><Sparkles className="w-3 h-3" /> Soliq bazasidan</Badge>}
                    </td>
                    <td className="tabular-nums text-slate-600">{c.tin}</td>
                    <td>
                      {c.addresses.length === 0 ? <span className="text-xs text-slate-400">— birinchi ETTN'da saqlanadi</span> : (
                        <div className="space-y-1">
                          {c.addresses.slice(0, 2).map((a, i) => (
                            <p key={i} className="text-slate-600 flex items-start gap-1.5"><MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                              <span><span className="text-slate-800">{a.addressText}</span> <span className="text-xs text-slate-400">· {[regionName(a.oblastCode), districtName(a.oblastCode, a.rayonCode)].filter(Boolean).join(', ')}</span></span>
                            </p>
                          ))}
                          {c.addresses.length > 2 && <p className="text-xs text-slate-400 pl-5">yana {c.addresses.length - 2} ta</p>}
                        </div>
                      )}
                    </td>
                    <td className="text-right">
                      {manage && <div className="flex justify-end gap-1 opacity-60 group-hover:opacity-100">
                        <button onClick={() => setEdit(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"><Pencil className="w-4 h-4" /></button>
                        <button onClick={() => setDel(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                      </div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {edit && <CustomerModal customer={edit} onClose={() => setEdit(null)} />}
      <Confirm open={!!del} danger title="Mijozni o'chirish" confirmText="O'chirish" onClose={() => setDel(null)} onConfirm={doDelete}
        text={<><b>{del?.name}</b> va uning saqlangan manzillari o'chiriladi. Fakturalar va reyslar tarixiga ta'sir qilmaydi.</>} />
    </div>
  )
}

function CustomerModal({ customer, onClose }: { customer: Partial<Customer>; onClose: () => void }) {
  const qc = useQueryClient()
  const [tin, setTin] = useState(customer.tin || '')
  const [name, setName] = useState(customer.name || '')
  const [addresses, setAddresses] = useState<Address[]>(customer.addresses?.length ? customer.addresses.map(a => ({ ...a })) : [emptyAddress()])
  const [saving, setSaving] = useState(false)
  const [looking, setLooking] = useState(false)

  async function lookup() {
    setLooking(true)
    try {
      const { data } = await buxApi.get(`/customers/lookup/${tin}`)
      const s = data.data.soliq
      if (!data.data.configured) toast("Soliq API sozlanmagan — Sozlamalar bo'limida kiriting")
      else if (!s) toast('Soliq bazasida topilmadi')
      else {
        setName(s.name)
        if (s.address && !addresses.some(a => a.addressText)) setAddresses([{ addressText: s.address, oblastCode: s.oblastCode, rayonCode: s.rayonCode }])
        toast.success('Soliq bazasidan topildi')
      }
    } catch (err) { toast.error(errMsg(err)) } finally { setLooking(false) }
  }

  async function save() {
    setSaving(true)
    try {
      const body = { tin, name, addresses: addresses.filter(a => a.addressText.trim()) }
      if (customer.id) await buxApi.put(`/customers/${customer.id}`, body)
      else await buxApi.post('/customers', body)
      toast.success('Saqlandi'); qc.invalidateQueries({ queryKey: ['bux', 'customers'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title={customer.id ? customer.name : 'Yangi mijoz'}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} onClick={save}>Saqlash</Button></>}>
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
        <p className="text-sm font-semibold text-slate-800 mb-1">Tushirish manzillari</p>
        <p className="text-xs text-slate-500 mb-3">Birinchisi ETTN'da standart sifatida taklif qilinadi</p>
        <div className="space-y-3">
          {addresses.map((a, i) => (
            <div key={i} className="p-3 rounded-xl ring-1 ring-slate-200 bg-slate-50/50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-500">{i === 0 ? 'Asosiy manzil' : `${i + 1}-manzil`}</span>
                {addresses.length > 1 && <button onClick={() => setAddresses(xs => xs.filter((_, j) => j !== i))} className="text-xs text-rose-600 hover:underline">olib tashlash</button>}
              </div>
              <AddressPicker value={a} onChange={v => setAddresses(xs => xs.map((x, j) => (j === i ? v : x)))} />
            </div>
          ))}
        </div>
        <button onClick={() => setAddresses(xs => [...xs, emptyAddress()])} className="mt-3 inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700 font-medium"><Plus className="w-4 h-4" /> Manzil qo'shish</button>
      </div>
    </Modal>
  )
}
