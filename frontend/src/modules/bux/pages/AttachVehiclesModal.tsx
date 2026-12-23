import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import buxApi, { errMsg } from '../lib/buxApi'
import { tons } from '../lib/format'
import { Badge, Button, Empty, Field, Modal, Plate, Select, Spinner, cx } from '../ui/kit'
import { Company, companyName } from '../ui/Companies'

interface Row { id: string; plateNumber: string; vehicleModel: string | null; driverName: string | null; maxCapacity: number; ownerType: string; customerTin: string | null; isActive: boolean; alreadyAdded: boolean }

/** Boshqa korxonadagi mashinalarni qo'lda tanlab, joriy korxonaga ham biriktirish */
export default function AttachVehiclesModal({ sources, current, onClose }: { sources: Company[]; current?: Company; onClose: () => void }) {
  const qc = useQueryClient()
  const [from, setFrom] = useState(sources[0]?.id || '')
  const [carrier, setCarrier] = useState<'owner' | 'self'>('owner')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const { data = [], isLoading } = useQuery<Row[]>({ queryKey: ['bux', 'company-vehicles', from], enabled: Boolean(from), queryFn: async () => (await buxApi.get('/vehicles/company', { params: { from } })).data.data })
  const avail = data.filter(v => !v.alreadyAdded)
  const src = sources.find(c => c.id === from)

  async function save() {
    setSaving(true)
    try {
      const res = await buxApi.post('/vehicles/attach', { from, vehicleIds: [...sel], carrier })
      toast.success(res.data.message); qc.invalidateQueries({ queryKey: ['bux'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title="Boshqa korxonadan mashina biriktirish" subtitle={`Tanlangan mashinalar ${companyName(current)} uchun ham ishlaydi, avvalgi korxonasida ham qoladi`}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" disabled={!sel.size} loading={saving} onClick={save}>{sel.size ? `${sel.size} ta mashinani biriktirish` : 'Biriktirish'}</Button></>}>
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        <Field label="Qaysi korxonadan">
          <Select value={from} onChange={e => { setFrom(e.target.value); setSel(new Set()) }}>{sources.map(c => <option key={c.id} value={c.id}>{companyName(c)}</option>)}</Select>
        </Field>
        <Field label="TTYda tashuvchi kim bo'ladi" hint="Yollangan va mijoz mashinalarida egasi o'zgarmaydi">
          <Select value={carrier} onChange={e => setCarrier(e.target.value as 'owner' | 'self')}>
            <option value="owner">{companyName(src)} (mashina egasi)</option>
            <option value="self">{companyName(current)} (ijaraga olgan bo'lsa)</option>
          </Select>
        </Field>
      </div>
      {isLoading ? <Spinner /> : data.length === 0 ? <Empty title="Bu korxonada mashina yo'q" /> : (
        <>
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm text-slate-600">{avail.length} ta biriktirilmagan mashina</p>
            {avail.length > 0 && <button className="text-sm text-indigo-600 hover:underline" onClick={() => setSel(sel.size === avail.length ? new Set() : new Set(avail.map(v => v.id)))}>{sel.size === avail.length ? 'Tanlovni bekor qilish' : 'Hammasini tanlash'}</button>}
          </div>
          <div className="rounded-xl ring-1 ring-slate-200 divide-y divide-slate-100 max-h-[50vh] overflow-y-auto bux-scroll">
            {data.map(v => (
              <label key={v.id} className={cx('flex items-center gap-3 px-3 py-2.5 text-sm', v.alreadyAdded ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50')}>
                <input type="checkbox" className="accent-indigo-600" disabled={v.alreadyAdded} checked={sel.has(v.id)}
                  onChange={() => setSel(s => { const n = new Set(s); n.has(v.id) ? n.delete(v.id) : n.add(v.id); return n })} />
                <Plate value={v.plateNumber} small />
                <span className="text-slate-700 truncate flex-1">{v.driverName || v.vehicleModel || '—'}</span>
                <span className="text-xs text-slate-500 tabular-nums">{tons(v.maxCapacity)} t</span>
                {v.customerTin ? <Badge>mijozniki</Badge> : v.ownerType === 'third_party' && <Badge>yollangan</Badge>}
                {!v.isActive && <Badge>faol emas</Badge>}
                {v.alreadyAdded && <Badge>bor</Badge>}
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
