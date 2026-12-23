import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { UserCog, Plus, Pencil } from 'lucide-react'
import { companyName, useCompanies } from '../ui/Companies'
import buxApi, { errMsg } from '../lib/buxApi'
import { ROLE_LABEL, fmtDateTime } from '../lib/format'
import { Card, PageHeader, Button, Badge, Input, Select, Field, Modal, Empty, Spinner, Toggle } from '../ui/kit'

interface U { id: string; email: string; fullName: string; role: string; isActive: boolean; createdAt: string }
const ROLE_HINT: Record<string, string> = {
  admin: "Hammasi: xodimlar, sozlamalar, ETTN",
  accountant: 'Faktura yuklash, ETTN yaratish, mashina va mijozlar',
  viewer: "Faqat ko'rish va fayllarni yuklab olish",
}

export default function UsersPage() {
  const companies = useCompanies().data
  const cur = companies?.companies.find(c => c.id === companies.currentId)
  const [edit, setEdit] = useState<Partial<U> | null>(null)
  const { data = [], isLoading } = useQuery<U[]>({ queryKey: ['bux', 'users'], queryFn: async () => (await buxApi.get('/users')).data.data })
  return (
    <div className="bux-rise">
      <PageHeader title="Xodimlar" icon={<UserCog className="w-5 h-5" />} subtitle={cur && !cur.isMain ? `Bu yerda qo'shilgan xodim faqat ${companyName(cur)} hisobini ko'radi` : "Buxgalteriya bo'limiga alohida login bilan kiradiganlar — hamma korxonani ko'radi"}
        actions={<Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setEdit({ role: 'accountant', isActive: true })}>Xodim qo'shish</Button>} />
      <Card>
        {isLoading ? <Spinner /> : data.length === 0 ? (
          <Empty icon={<UserCog className="w-6 h-6" />} title="Xodimlar yo'q" text="Hisobchilar uchun login yarating — ular /bux/login orqali kiradi." />
        ) : (
          <div className="divide-y divide-slate-100">
            {data.map(u => (
              <div key={u.id} className="flex items-center gap-4 px-5 py-4">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                  {u.fullName.split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900 truncate">{u.fullName} {!u.isActive && <Badge className="ml-1">faol emas</Badge>}</p>
                  <p className="text-sm text-slate-500 truncate">{u.email} · {fmtDateTime(u.createdAt).slice(0, 10)}</p>
                </div>
                <Badge className={u.role === 'admin' ? 'bg-indigo-50 text-indigo-700 ring-indigo-200' : u.role === 'accountant' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : undefined}>{ROLE_LABEL[u.role] || u.role}</Badge>
                <button onClick={() => setEdit(u)} className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"><Pencil className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}
      </Card>
      {edit && <UserModal user={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function UserModal({ user, onClose }: { user: Partial<U>; onClose: () => void }) {
  const qc = useQueryClient()
  const [f, setF] = useState({ fullName: user.fullName || '', email: user.email || '', role: user.role || 'accountant', password: '', isActive: user.isActive !== false })
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try {
      if (user.id) await buxApi.put(`/users/${user.id}`, { fullName: f.fullName, role: f.role, isActive: f.isActive, password: f.password || undefined })
      else await buxApi.post('/users', f)
      toast.success('Saqlandi'); qc.invalidateQueries({ queryKey: ['bux', 'users'] }); onClose()
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }
  return (
    <Modal open onClose={onClose} title={user.id ? user.fullName : 'Yangi xodim'}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="primary" loading={saving} onClick={save}>Saqlash</Button></>}>
      <div className="grid gap-4">
        <Field label="F.I.Sh."><Input value={f.fullName} onChange={e => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label="Login (email yoki telefon)"><Input value={f.email} disabled={!!user.id} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Rol" hint={ROLE_HINT[f.role]}>
          <Select value={f.role} onChange={e => setF({ ...f, role: e.target.value })}>
            {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label={user.id ? 'Yangi parol' : 'Parol'} hint={user.id ? "O'zgartirmaslik uchun bo'sh qoldiring" : 'Kamida 6 belgi'}>
          <Input type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
        </Field>
        {user.id && <Toggle checked={f.isActive} onChange={v => setF({ ...f, isActive: v })} label="Faol" />}
      </div>
    </Modal>
  )
}
