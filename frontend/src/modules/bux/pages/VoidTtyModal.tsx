// "Didox'dagi TTY bekor qilingan": arxivda holat yo'q, shuning uchun bekor qilinganini odam belgilaydi — faktura qayta ochiladi.

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import buxApi, { errMsg } from '../lib/buxApi'
import { tons } from '../lib/format'
import { Modal, Button, Field, Input } from '../ui/kit'

export default function VoidTtyModal({ inv, onClose }: { inv: { id: string; invoiceNumber: string; quantity: number; didoxOnly: string[] }; onClose: () => void }) {
  const qc = useQueryClient()
  const [picked, setPicked] = useState<Set<string>>(new Set(inv.didoxOnly.length === 1 ? inv.didoxOnly : []))
  const [left, setLeft] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const some = picked.size > 0 && picked.size < inv.didoxOnly.length
  const toggle = (n: string) => setPicked(s => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x })
  async function save() {
    setSaving(true)
    try {
      const r = await buxApi.post(`/invoices/${inv.id}/tty-void`, { numbers: [...picked], note, remainingQty: some ? left : undefined })
      toast.success(r.data.message); qc.invalidateQueries({ queryKey: ['bux'] }); onClose()
    } catch (e) { toast.error(errMsg(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Didox'dagi TTY bekor qilingan" subtitle={`Faktura № ${inv.invoiceNumber} · ${tons(inv.quantity)} t`}
      footer={<><Button variant="ghost" onClick={onClose}>Orqaga</Button><Button variant="primary" loading={saving} disabled={!picked.size || note.trim().length < 3 || (some && !left.trim())} onClick={save}>Saqlash</Button></>}>
      <div className="space-y-4 text-sm text-slate-600">
        <p>Didox'da bekor qilingan yoki rad etilgan TTY'larni belgilang. Fakturaga yana TTY yozish mumkin bo'ladi.</p>
        <div className="max-h-48 overflow-y-auto rounded-lg ring-1 ring-slate-200 divide-y divide-slate-100">
          {inv.didoxOnly.map(n => (
            <label key={n} className="flex items-center gap-2 px-3 py-2 cursor-pointer text-slate-900">
              <input type="checkbox" className="accent-indigo-600" checked={picked.has(n)} onChange={() => toggle(n)} />{n}
            </label>
          ))}
        </div>
        {some && <Field label="Bekor qilinmagan TTY'lar jami necha tonna?"><Input value={left} onChange={e => setLeft(e.target.value)} inputMode="decimal" placeholder="masalan, 15" /></Field>}
        <Field label="Izoh"><Input value={note} onChange={e => setNote(e.target.value)} placeholder="masalan, mijoz qaytardi, Didox'da bekor qilindi" /></Field>
      </div>
    </Modal>
  )
}
