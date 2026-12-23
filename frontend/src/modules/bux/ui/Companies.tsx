import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Building2, Calculator, Check, ChevronsUpDown, Plus } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { switchCompany } from '../lib/company'
import { Button, Field, Input, Modal, cx } from './kit'

export interface Company { id: string; isMain: boolean; name: string | null; tin: string | null; invoices: number; trips: number; vehicles: number }
interface Data { currentId: string; canManage: boolean; companies: Company[] }

export const companyName = (c?: Company | null) => c?.name || (c?.isMain ? 'Asosiy korxona' : 'Nomsiz korxona')
export function useCompanies() {
  return useQuery<Data>({ queryKey: ['bux', 'companies'], queryFn: async () => (await buxApi.get('/companies')).data.data })
}

/** Yon menyu tepasi: joriy korxona va almashtirish */
export function CompanySwitcher() {
  const { data } = useCompanies()
  const [open, setOpen] = useState(false)
  const [add, setAdd] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  const cur = data?.companies.find(c => c.id === data.currentId)
  const active = Boolean(data && (data.companies.length > 1 || data.canManage))
  return (
    <div ref={ref} className="relative px-3 pt-4 pb-3">
      <button type="button" disabled={!active} onClick={() => setOpen(v => !v)} title="Korxonani almashtirish"
        className={cx('w-full flex items-center gap-3 p-2 rounded-xl text-left', active && 'hover:bg-slate-50 ring-1 ring-inset ring-slate-200')}>
        <span className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30"><Calculator className="w-5 h-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900 leading-tight truncate">{cur ? companyName(cur) : 'Buxgalteriya'}</span>
          <span className="block text-xs text-slate-500 truncate">{cur?.tin ? `STIR ${cur.tin}` : 'Buxgalteriya'}</span>
        </span>
        {active && <ChevronsUpDown className="w-4 h-4 text-slate-400 shrink-0" />}
      </button>
      {open && data && (
        <div className="absolute left-3 right-3 top-full -mt-1 z-50 bg-white rounded-xl shadow-xl ring-1 ring-slate-200 p-1.5">
          <div className="max-h-72 overflow-y-auto bux-scroll">
            {data.companies.map(c => (
              <button key={c.id} type="button" onClick={() => (c.id === data.currentId ? setOpen(false) : switchCompany(c.isMain ? null : c.id))}
                className={cx('w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left', c.id === data.currentId ? 'bg-indigo-50' : 'hover:bg-slate-50')}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-800 truncate">{companyName(c)}</span>
                  <span className="block text-xs text-slate-500">{c.tin ? `STIR ${c.tin}` : "STIR kiritilmagan"}</span>
                </span>
                {c.id === data.currentId && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
              </button>
            ))}
          </div>
          {data.canManage && (
            <div className="border-t border-slate-100 mt-1 pt-1">
              <button type="button" onClick={() => { setOpen(false); setAdd(true) }} className="w-full flex items-center gap-2 px-2.5 h-9 rounded-lg text-sm font-medium text-indigo-600 hover:bg-indigo-50"><Plus className="w-4 h-4" /> Korxona qo'shish</button>
              <Link to="/bux/korxonalar" onClick={() => setOpen(false)} className="flex items-center gap-2 px-2.5 h-9 rounded-lg text-sm text-slate-600 hover:bg-slate-50"><Building2 className="w-4 h-4 text-slate-400" /> Hamma korxonalar</Link>
            </div>
          )}
        </div>
      )}
      {add && <AddCompanyModal onClose={() => setAdd(false)} />}
    </div>
  )
}

export function AddCompanyModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [tin, setTin] = useState('')
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try {
      const res = await buxApi.post('/companies', { name, tin })
      toast.success(res.data.message)
      qc.clear()
      switchCompany(res.data.data.id, '/bux/sozlamalar')
    } catch (err) { toast.error(errMsg(err)); setSaving(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Korxona qo'shish" subtitle="Fakturalari, TTYlari, mijozlari va mashinalari alohida yuritiladi"
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} disabled={!name.trim() || tin.length !== 9} onClick={save}>Qo'shish</Button></>}>
      <div className="space-y-4">
        <Field label="Korxona nomi"><Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder='"NAMUNA" MCHJ' /></Field>
        <Field label="STIR" hint="9 raqam — Didox'da yuk jo'natuvchi shu bo'ladi" error={tin && tin.length !== 9 ? `${tin.length}/9` : null}>
          <Input value={tin} onChange={e => setTin(e.target.value.replace(/\D/g, '').slice(0, 9))} inputMode="numeric" className="tabular-nums" />
        </Field>
        <p className="text-sm text-slate-600">Qo'shilgach yangi korxonaning Sozlamalari ochiladi — yuklash manzilini kiriting.</p>
      </div>
    </Modal>
  )
}
