import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Trash2, Search, ExternalLink } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { uzToday, tons } from '../lib/format'
import { Modal, Button, Field, Input, Select } from '../ui/kit'

interface Item { productName: string; productMxik: string; unitName: string; quantity: string; price: string; packaging: string; unitQty?: number; unitCode?: string }
const blankItem = (): Item => ({ productName: 'Sement', productMxik: '02523002001236004', unitName: 'tonna', quantity: '', price: '', packaging: '' })

/**
 * invoice — tahrirlash; prefill — o'qilmagan PDF'dan qisman ajratilgan ma'lumot (yangi faktura sifatida saqlanadi),
 * onOpenPdf — shu PDF'ni yonida ochib ko'rish.
 */
export default function InvoiceFormModal({ invoice: editing, prefill, onClose, onSaved, onOpenPdf }: {
  invoice?: any; prefill?: any; onClose: () => void; onSaved?: (invoice: any) => void; onOpenPdf?: () => void
}) {
  const qc = useQueryClient()
  const invoice = editing || prefill
  const [f, setF] = useState({
    invoiceNumber: invoice?.invoiceNumber || '', invoiceDate: invoice?.invoiceDate || uzToday(),
    buyerTin: invoice?.buyerTin || '', buyerName: invoice?.buyerName || '',
    contractNumber: invoice?.contractNumber || '', contractDate: invoice?.contractDate || '',
  })
  const [items, setItems] = useState<Item[]>(
    invoice?.items?.length
      ? invoice.items.map((it: any) => ({ productName: it.productName || '', productMxik: it.productMxik || '', unitName: it.unitName || 'tonna', quantity: String(it.quantity ?? ''), price: String(it.price ?? ''), packaging: it.packaging || '', unitQty: it.unitQty || undefined, unitCode: it.unitCode || undefined }))
      : [blankItem()],
  )
  const [saving, setSaving] = useState(false)
  const [looking, setLooking] = useState(false)
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }))
  const setItem = (i: number, patch: Partial<Item>) => setItems(xs => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const total = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)

  async function lookup() {
    const tin = f.buyerTin.replace(/\D/g, '')
    if (tin.length !== 9 && tin.length !== 14) { toast.error('STIR 9 xonali bo\'lishi kerak'); return }
    setLooking(true)
    try {
      const { data } = await buxApi.get(`/customers/lookup/${tin}`)
      const name = data.data.local?.name || data.data.soliq?.name
      if (name) { set('buyerName', name); toast.success('Mijoz topildi') }
      else toast(data.data.configured ? 'Soliq bazasida topilmadi' : "Mijozlar ro'yxatida yo'q (Soliq API sozlanmagan)")
    } catch (err) { toast.error(errMsg(err)) } finally { setLooking(false) }
  }

  async function save() {
    setSaving(true)
    try {
      const body = { ...f, ...(prefill?.fileName && !editing ? { fileName: prefill.fileName } : {}), items: items.map(it => ({ ...it, quantity: Number(it.quantity) || 0, price: Number(it.price) || 0, packaging: it.packaging || null })) }
      const res = editing ? await buxApi.put(`/invoices/${editing.id}`, body) : await buxApi.post('/invoices', body)
      toast.success(editing ? 'Faktura yangilandi' : `Faktura № ${body.invoiceNumber} qo'shildi — “Kutilmoqda” ro'yxatida`)
      qc.invalidateQueries({ queryKey: ['bux'] })
      onSaved?.(res.data?.data)
      onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="xl" title={editing ? `Faktura № ${editing.invoiceNumber}` : "Fakturani qo'lda kiritish"}
      subtitle={prefill?.fileName
        ? <span className="inline-flex flex-wrap items-center gap-2">{prefill.fileName} — o'qilgan qismi to'ldirildi, qolganini PDF'dan ko'chiring
            {onOpenPdf && <button onClick={onOpenPdf} className="inline-flex items-center gap-1 text-indigo-600 hover:underline"><ExternalLink className="w-3.5 h-3.5" /> PDF'ni ochish</button>}</span>
        : "PDF bo'lmagan yoki tuzatish kerak bo'lgan fakturalar uchun"}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} onClick={save}>Saqlash</Button></>}>
      <div className="grid sm:grid-cols-4 gap-4">
        <Field label="Faktura raqami"><Input value={f.invoiceNumber} onChange={e => set('invoiceNumber', e.target.value)} placeholder="123" /></Field>
        <Field label="Sana"><Input type="date" value={f.invoiceDate} onChange={e => set('invoiceDate', e.target.value)} /></Field>
        <Field label="Shartnoma raqami"><Input value={f.contractNumber} onChange={e => set('contractNumber', e.target.value)} /></Field>
        <Field label="Shartnoma sanasi"><Input type="date" value={f.contractDate} onChange={e => set('contractDate', e.target.value)} /></Field>
        <Field label="Xaridor STIR">
          <div className="flex gap-2">
            <Input value={f.buyerTin} onChange={e => set('buyerTin', e.target.value.replace(/\D/g, '').slice(0, 14))} inputMode="numeric" placeholder="9 xonali" />
            <Button variant="secondary" loading={looking} onClick={lookup} title="Qidirish" icon={<Search className="w-4 h-4" />} />
          </div>
        </Field>
        <Field label="Xaridor nomi" className="sm:col-span-3"><Input value={f.buyerName} onChange={e => set('buyerName', e.target.value)} /></Field>
      </div>

      <div className="mt-6">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-slate-800">Tovarlar</p>
          <span className="text-sm text-slate-500">Jami: <b className="text-slate-900 tabular-nums">{tons(total)}</b>{editing?.needsTons ? '' : ' t'}</span>
        </div>
        {items.some(it => it.unitQty) && <p className="mb-2 text-xs text-slate-600">Miqdor ustunida — og'irligi (tonna). Fakturadagi asl miqdor: {items.filter(it => it.unitQty).map(it => `${tons(it.unitQty)} ${it.unitName}`).join('; ')}.</p>}
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-[2fr_1.3fr_0.8fr_0.9fr_0.9fr_1fr_36px] gap-2 items-center p-2 sm:p-0 rounded-xl ring-1 ring-slate-200 sm:ring-0">
              <Input value={it.productName} onChange={e => setItem(i, { productName: e.target.value })} placeholder="Tovar nomi" className="col-span-2 sm:col-span-1" />
              <Input value={it.productMxik} onChange={e => setItem(i, { productMxik: e.target.value.replace(/\D/g, '').slice(0, 17) })} placeholder="IKPU (17)" />
              <Input value={it.unitName} onChange={e => setItem(i, { unitName: e.target.value })} placeholder="tonna" />
              <Input type="number" step="0.001" value={it.quantity} onChange={e => setItem(i, { quantity: e.target.value })} placeholder="Miqdor" className="text-right" />
              <Input type="number" value={it.price} onChange={e => setItem(i, { price: e.target.value })} placeholder="Narx" className="text-right" />
              <Select value={it.packaging} onChange={e => setItem(i, { packaging: e.target.value })}>
                <option value="">Avto (nomidan)</option>
                <option value="bag">Qopli</option>
                <option value="bulk">Sochma</option>
              </Select>
              <button onClick={() => setItems(xs => xs.length > 1 ? xs.filter((_, j) => j !== i) : xs)} className="h-9 w-9 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
        <button onClick={() => setItems(xs => [...xs, blankItem()])} className="mt-3 inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700 font-medium"><Plus className="w-4 h-4" /> Tovar qo'shish</button>
      </div>
    </Modal>
  )
}
