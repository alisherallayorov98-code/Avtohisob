import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Building2, Plus, Trash2 } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { switchCompany } from '../lib/company'
import { Badge, Button, Card, Confirm, PageHeader, Spinner } from '../ui/kit'
import { AddCompanyModal, Company, companyName, useCompanies } from '../ui/Companies'

export default function CompaniesPage() {
  const qc = useQueryClient()
  const { data, isLoading } = useCompanies()
  const [add, setAdd] = useState(false)
  const [del, setDel] = useState<Company | null>(null)
  const [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try { toast.success((await buxApi.delete(`/companies/${del!.id}`)).data.message); setDel(null); qc.invalidateQueries({ queryKey: ['bux', 'companies'] }) }
    catch (err) { toast.error(errMsg(err)) } finally { setBusy(false) }
  }
  return (
    <div className="bux-rise">
      <PageHeader title="Korxonalar" icon={<Building2 className="w-5 h-5" />} subtitle="Har korxonaning hisobi alohida — bir-biriga qo'shilmaydi"
        actions={data?.canManage && <Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setAdd(true)}>Korxona qo'shish</Button>} />
      <Card>
        {isLoading || !data ? <Spinner /> : (
          <div className="divide-y divide-slate-100">
            {data.companies.map(c => {
              const current = c.id === data.currentId
              return (
                <div key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 truncate">{companyName(c)} {c.isMain && <Badge className="ml-1">asosiy</Badge>}</p>
                    <p className="text-sm text-slate-500">{c.tin ? `STIR ${c.tin}` : "STIR kiritilmagan"} · {c.invoices} ta faktura · {c.trips} ta TTY · {c.vehicles} ta mashina</p>
                  </div>
                  {current ? <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200">hozir shu ochiq</Badge> : <Button size="sm" onClick={() => switchCompany(c.isMain ? null : c.id)}>O'tish</Button>}
                  {data.canManage && !c.isMain && !current && !c.invoices && !c.trips && (
                    <Button size="sm" variant="ghost" title="O'chirish" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700" icon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setDel(c)} />
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>
      <p className="text-sm text-slate-500 mt-3">Nomi va STIRini o'zgartirish uchun o'sha korxonaga o'tib, Sozlamalarni oching.</p>
      {add && <AddCompanyModal onClose={() => setAdd(false)} />}
      <Confirm open={!!del} danger title="Korxonani o'chirish" confirmText="O'chirish" loading={busy} onClose={() => setDel(null)} onConfirm={remove}
        text={<><b>{companyName(del)}</b> o'chiriladi. Bu faqat bo'sh korxona uchun: unda faktura, TTY, mijoz yoki xodim bo'lsa o'chmaydi.</>} />
    </div>
  )
}
