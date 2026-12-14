import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Wallet, Loader2, Download, Ban } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import Pager from '../ui/Pager'
import DateRangeFilter from '../ui/DateRangeFilter'
import SearchSelect from '../ui/SearchSelect'
import { useSavdoAdmin } from '../lib/useSavdoAdmin'
import RowMenu from '../ui/RowMenu'
import { formatDate } from '../../../lib/utils'
import ReasonDialog from '../ui/ReasonDialog'

interface Option { id: string; name: string; phone?: string | null }
interface Payment {
  id: string
  amount: string
  method: string
  note?: string | null
  paidAt: string
  cancelled: boolean
  customer: { id: string; name: string }
  sale: { id: string; documentNumber: string } | null
}
interface OpenSale {
  id: string
  documentNumber: string
  balance: number
}
interface DebtInfo {
  totalDebt: number
  advanceCredit: number
  sales: OpenSale[]
}

export default function PaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([])
  const [customers, setCustomers] = useState<Option[]>([])
  const [loading, setLoading] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [customerId, setCustomerId] = useState('')
  const [debtInfo, setDebtInfo] = useState<DebtInfo | null>(null)
  const [saleId, setSaleId] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'bank' | 'card'>('bank')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [page, setPage] = useState(1)
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 })
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [cancellingId, setCancellingId] = useState('')
  const [reasonFor, setReasonFor] = useState('')
  const isAdmin = useSavdoAdmin()

  const fetchPayments = useCallback(() => {
    setLoading(true)
    savdoApi.get('/payments', { params: { page, ...(from && { from }), ...(to && { to }) } })
      .then(res => {
        setPayments(res.data.data ?? [])
        setMeta({ total: res.data.meta?.total ?? 0, totalPages: res.data.meta?.totalPages ?? 1 })
      })
      .catch(() => toast.error('To\'lovlarni yuklab bo\'lmadi'))
      .finally(() => setLoading(false))
  }, [page, from, to])

  useEffect(() => { setPage(1) }, [from, to])

  async function handleExport() {
    setExporting(true)
    try {
      const res = await savdoApi.get('/payments/export.xlsx', { params: { ...(from && { from }), ...(to && { to }) }, responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const a = document.createElement('a')
      a.href = url
      a.download = 'tolovlar.xlsx'
      a.click()
      window.URL.revokeObjectURL(url)
    } catch {
      toast.error('Excel yuklab bo\'lmadi')
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    fetchPayments()
    savdoApi.get('/customers/options').then(res => setCustomers(res.data.data ?? [])).catch(() => {})
  }, [fetchPayments])

  // Rassrochka sahifasidan "To'lov qabul qilish" — forma mijoz/sotuv/summa bilan ochiladi
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    const c = params.get('customerId')
    if (!c) return
    setShowForm(true); setCustomerId(c); setSaleId(params.get('saleId') || ''); setAmount(params.get('amount') || ''); setMethod('cash')
    setParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!customerId) { setDebtInfo(null); setSaleId(''); return }
    savdoApi.get(`/payments/customer/${customerId}/debt`)
      .then(res => setDebtInfo(res.data.data))
      .catch(() => toast.error('Qarzni yuklab bo\'lmadi'))
  }, [customerId])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!customerId) { toast.error('Mijozni tanlang'); return }
    if (!amount || Number(amount) <= 0) { toast.error('Summani kiriting'); return }
    setSaving(true)
    try {
      await submitPayment(false)
      toast.success('To\'lov qayd etildi')
      setCustomerId(''); setSaleId(''); setAmount(''); setNote(''); setShowForm(false)
      setReasonFor('')
      fetchPayments()
    } catch (err: any) {
      const status = err?.response?.status
      const message = err?.response?.data?.error || 'Xato yuz berdi'
      // Takroriy to'lov qorovuli (409) — foydalanuvchi tasdiqlasa force bilan qayta yuboriladi
      if (status === 409 && message.includes('bir necha daqiqa oldin')) {
        if (window.confirm(`${message}\n\nBaribir qayd etaymi?`)) {
          try {
            await submitPayment(true)
            toast.success('To\'lov qayd etildi')
            setCustomerId(''); setSaleId(''); setAmount(''); setNote(''); setShowForm(false)
            fetchPayments()
          } catch (err2: any) {
            toast.error(err2?.response?.data?.error || 'Xato yuz berdi')
          }
        }
      } else {
        toast.error(message)
      }
    } finally {
      setSaving(false)
    }
  }

  function handleCancel(id: string) { setReasonFor(id) }

  async function doCancel(reason: string) {
    const id = reasonFor
    setCancellingId(id)
    try {
      await savdoApi.post(`/payments/${id}/cancel`, { reason })
      toast.success('To\'lov bekor qilindi')
      fetchPayments()
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Xato yuz berdi')
    } finally {
      setCancellingId('')
    }
  }

  function submitPayment(force: boolean) {
    return savdoApi.post('/payments', {
      customerId,
      amount: Number(amount),
      saleId: saleId || null,
      method,
      note: note.trim() || null,
      force,
    })
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      {reasonFor && (
        <ReasonDialog title="To'lovni bekor qilish" description="Bir kassa operatsiyasi bir necha fakturaga taqsimlangan bo'lsa, BUTUN guruh bekor qilinadi."
          confirmLabel="Bekor qilish" danger onConfirm={doCancel} onClose={() => setReasonFor('')} />
      )}
      <div className="flex items-center justify-between mb-5 gap-3 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-800">To'lov / Qarz</h1>
          <p className="text-sm text-gray-500">Mijozdan to'lov qabul qilish — eng eski fakturadan boshlab yopiladi</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} />
          <button
            onClick={handleExport}
            disabled={exporting}
            className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 text-sm font-medium transition-colors disabled:opacity-60"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Excel
          </button>
          <button
            onClick={() => setShowForm(v => !v)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" /> To'lov qabul qilish
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="mb-5 p-4 bg-white border border-gray-200 rounded-xl space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Mijoz</label>
              <SearchSelect
                options={customers.map(c => ({ id: c.id, label: c.name, sublabel: c.phone || undefined }))}
                value={customerId}
                onChange={setCustomerId}
                placeholder="Mijoz tanlang yoki qidiring..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Summa</label>
              <input type="number" min="0.01" step="any" value={amount} onChange={e => setAmount(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">To'lov usuli</label>
              <select value={method} onChange={e => setMethod(e.target.value as any)} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
                <option value="bank">Perechisleniya (bank)</option>
                <option value="cash">Naqd</option>
                <option value="card">Karta</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Izoh / to'lov topshirig'i №</label>
              <input value={note} onChange={e => setNote(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600" />
            </div>
          </div>

          {debtInfo && (
            <div className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-3">
              <p className="text-amber-800">Joriy qarz: <b>{debtInfo.totalDebt.toLocaleString()}</b> so'm
                {debtInfo.advanceCredit > 0 && <span className="text-green-700"> · mijozning avansi: <b>{debtInfo.advanceCredit.toLocaleString()}</b> so'm (qarzdan ayrilgan)</span>}</p>
              {debtInfo.sales.filter(s => s.balance > 0).length > 0 && (
                <div className="mt-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Qaysi fakturaga yo'naltirilsin (ixtiyoriy — bo'sh qoldirilsa eng eskidan boshlanadi)</label>
                  <select value={saleId} onChange={e => setSaleId(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
                    <option value="">Avtomatik (eng eski)</option>
                    {debtInfo.sales.filter(s => s.balance > 0).map(s => (
                      <option key={s.id} value={s.id}>{s.documentNumber} — {s.balance.toLocaleString()} so'm</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <button type="submit" disabled={saving} className="px-4 py-2 bg-amber-700 hover:bg-amber-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Saqlash'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-700" /></div>
      ) : payments.length === 0 ? (
        <div className="text-center py-10 text-sm text-gray-400">
          <Wallet className="w-8 h-8 mx-auto mb-2 text-gray-300" />
          Hali to'lov qayd etilmagan
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Sana</th>
                <th className="text-left px-4 py-2.5 font-medium">Mijoz</th>
                <th className="text-left px-4 py-2.5 font-medium">Faktura</th>
                <th className="text-right px-4 py-2.5 font-medium">Summa</th>
                <th className="text-left px-4 py-2.5 font-medium">Usul</th>
                <th className="text-left px-4 py-2.5 font-medium">Holat</th>
                {isAdmin && <th className="text-right px-4 py-2.5 font-medium">Amal</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {payments.map(p => (
                <tr key={p.id} className={p.cancelled ? 'opacity-50' : ''}>
                  <td className="px-4 py-2.5 text-gray-500 savdo-num">{formatDate(p.paidAt)}</td>
                  <td className="px-4 py-2.5 font-medium text-gray-800">{p.customer.name}</td>
                  <td className="px-4 py-2.5 text-gray-500">{p.sale?.documentNumber || <span className="text-amber-600">Avans</span>}</td>
                  <td className="px-4 py-2.5 text-right savdo-num font-medium">{Number(p.amount).toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-gray-500" title={p.note || ''}>{p.method === 'bank' ? 'Perechisleniya' : p.method === 'card' ? 'Karta' : 'Naqd'}</td>
                  <td className="px-4 py-2.5">
                    {p.cancelled && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-700 font-medium">Bekor qilingan</span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-2.5 text-right">
                      {!p.cancelled && !String((p as any).groupId || '').startsWith('auto:') && (
                        <RowMenu items={[{ label: 'Bekor qilish', icon: <Ban className="w-4 h-4" />, danger: true, disabled: cancellingId === p.id, onClick: () => handleCancel(p.id) }]} />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} totalPages={meta.totalPages} total={meta.total} onChange={setPage} />
    </div>
  )
}
