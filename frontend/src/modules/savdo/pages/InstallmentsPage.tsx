import { useState, useEffect, useCallback } from 'react'
import { CalendarClock, Loader2, Download, Search } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import { downloadFile, fmtMoney } from '../lib/docs'
import { formatDate } from '../../../lib/utils'
import InstallmentDialog from '../ui/InstallmentDialog'
import ConvertInstallmentDialog from '../ui/ConvertInstallmentDialog'
import { useSavdoPerms } from '../lib/useSavdoAdmin'

// Rassrochka (bo'lib to'lash) shartnomalari: faol / muddati o'tgan / yopilgan.
// Sotuv "Rassrochka" to'lov turi bilan yaratiladi; to'lov "To'lov / Qarz" orqali qabul qilinadi.

type Filter = 'active' | 'overdue' | 'closed' | 'all'
interface Row {
  id: string; documentNumber: string; createdAt: string
  customer: { id: string; name: string; phone: string | null } | null
  months: number; paidMonths: number; total: number; paid: number; remaining: number
  overdueAmount: number; overdueDays: number; next: { dueDate: string; amount: number } | null; closed: boolean
}
interface Summary { activeCount: number; outstanding: number; overdueCount: number; overdueAmount: number; dueThisMonth: number }

const TABS: [Filter, string][] = [['active', 'Faol'], ['overdue', "Muddati o'tgan"], ['closed', 'Yopilgan'], ['all', 'Hammasi']]
const dayLabel = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

export default function InstallmentsPage() {
  const [filter, setFilter] = useState<Filter>('active')
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(false)
  const [openId, setOpenId] = useState('')
  const [convertOpen, setConvertOpen] = useState(false)
  const canConvert = useSavdoPerms()('sales.priceOverride')

  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 350); return () => clearTimeout(t) }, [search])

  const load = useCallback(() => {
    setLoading(true)
    savdoApi.get('/installments', { params: { status: filter, ...(q && { search: q }) } })
      .then(r => { setRows(r.data.data ?? []); setSummary(r.data.summary ?? null) })
      .catch(() => toast.error('Rassrochkalarni yuklab bo\'lmadi'))
      .finally(() => setLoading(false))
  }, [filter, q])
  useEffect(() => { load() }, [load])

  return (
    <div className="flex-1 overflow-y-auto p-6">
      {openId && <InstallmentDialog saleId={openId} onClose={() => { setOpenId(''); load() }} />}
      {convertOpen && (
        <ConvertInstallmentDialog onClose={() => setConvertOpen(false)}
          onDone={id => { setConvertOpen(false); load(); setOpenId(id) }} />
      )}
      <div className="flex items-center justify-between mb-5 gap-3 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold text-gray-800">Rassrochka</h1>
          <p className="text-sm text-gray-500">Bo'lib to'lashga sotilganlar — oyma-oy grafik va kechikishlar</p>
        </div>
        <div className="flex gap-2">
        {canConvert && (
          <button onClick={() => setConvertOpen(true)} title="Ilgari rassrochkaga sotilgan, lekin tizimga qarz deb kiritilgan sotuvlar"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-medium">
            <CalendarClock className="w-4 h-4" /> Eski sotuvni o'tkazish
          </button>
        )}
        <button onClick={() => downloadFile('/installments/export.xlsx', 'rassrochka.xlsx', { status: filter, ...(q && { search: q }) })}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50">
          <Download className="w-4 h-4" /> Excel
        </button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          <Card label="Faol shartnomalar" value={`${summary.activeCount} ta`} />
          <Card label="Undirilishi kerak (qoldiq)" value={fmtMoney(summary.outstanding)} />
          <Card label="Shu oy kutilmoqda" value={fmtMoney(summary.dueThisMonth)} />
          <Card label="Muddati o'tgan" value={`${fmtMoney(summary.overdueAmount)} · ${summary.overdueCount} ta`} cls={summary.overdueAmount ? 'text-red-600' : 'text-gray-800'} />
        </div>
      )}

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {TABS.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)}
            className={`px-3 py-1.5 rounded-lg border text-sm font-medium ${filter === v ? 'bg-amber-700 border-amber-700 text-white' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>{l}</button>
        ))}
        <div className="relative ml-auto">
          <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-2.5" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Mijoz, telefon yoki sotuv №"
            className="pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm w-64 focus:outline-none focus:ring-2 focus:ring-amber-600" />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-700" /></div>
      ) : rows.length === 0 ? (
        <div className="text-center py-10 text-sm text-gray-400">
          <CalendarClock className="w-8 h-8 mx-auto mb-2 text-gray-300" />
          {filter === 'overdue' ? "Muddati o'tgan to'lov yo'q" : "Rassrochka topilmadi. Savdo bo'limida to'lov turini \"Rassrochka\" qilib soting."}
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Mijoz</th>
                <th className="text-left px-4 py-2.5 font-medium">Sotuv</th>
                <th className="text-right px-4 py-2.5 font-medium">Jami</th>
                <th className="text-right px-4 py-2.5 font-medium">To'langan</th>
                <th className="text-right px-4 py-2.5 font-medium">Qoldiq</th>
                <th className="text-center px-4 py-2.5 font-medium">Oylar</th>
                <th className="text-left px-4 py-2.5 font-medium">Keyingi to'lov</th>
                <th className="text-right px-4 py-2.5 font-medium">Kechikkan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => (
                <tr key={r.id} onClick={() => setOpenId(r.id)} className="cursor-pointer hover:bg-amber-50/40">
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-gray-800">{r.customer?.name || '—'}</span>
                    {r.customer?.phone && <span className="block text-xs text-gray-400">{r.customer.phone}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-gray-500">{r.documentNumber}<span className="block text-xs text-gray-400">{formatDate(r.createdAt)}</span></td>
                  <td className="px-4 py-2.5 text-right savdo-num">{fmtMoney(r.total)}</td>
                  <td className="px-4 py-2.5 text-right savdo-num text-green-700">{fmtMoney(r.paid)}</td>
                  <td className="px-4 py-2.5 text-right savdo-num font-medium">{fmtMoney(r.remaining)}</td>
                  <td className="px-4 py-2.5 text-center text-gray-500">{r.paidMonths}/{r.months}</td>
                  <td className="px-4 py-2.5 text-gray-600">
                    {r.next ? <>{dayLabel(r.next.dueDate)}<span className="block text-xs text-gray-400 savdo-num">{fmtMoney(r.next.amount)}</span></>
                      : <span className="text-green-700 text-xs font-medium">Yopilgan</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {r.overdueAmount > 0
                      ? <span className="text-red-600 font-medium savdo-num">{fmtMoney(r.overdueAmount)}<span className="block text-xs">{r.overdueDays} kun</span></span>
                      : <span className="text-gray-300">—</span>}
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

function Card({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <p className="text-xs text-gray-400">{label}</p>
      <p className={`text-lg font-semibold savdo-num ${cls || 'text-gray-800'}`}>{value}</p>
    </div>
  )
}
