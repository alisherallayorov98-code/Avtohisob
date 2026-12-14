import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { X, Loader2, Printer, Wallet, Pencil } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import { openPrint, fmtMoney } from '../lib/docs'
import { useSavdoPerms } from '../lib/useSavdoAdmin'
import ConvertInstallmentDialog from './ConvertInstallmentDialog'
import { formatDate } from '../../../lib/utils'

// Rassrochka shartnomasi: to'lov grafigi (oyma-oy holat) va to'lovlar tarixi.
// Hisob serverda (lib/installmentMath.ts) — bu yerda faqat ko'rsatiladi.

interface Row { no: number; dueDate: string; amount: number; paid: number; remaining: number; status: string; daysLate: number }
interface Detail {
  id: string; documentNumber: string; createdAt: string
  customer: { id: string; name: string; phone: string | null }
  months: number; downPayment: number; markupPct: number; markup: number
  rows: Row[]; total: number; paid: number; remaining: number; overdueAmount: number; overdueDays: number
  next: { dueDate: string; amount: number } | null; closed: boolean
  payments: { id: string; amount: number; method: string; paidAt: string; note: string | null }[]
}

const STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: "To'langan", cls: 'bg-green-50 text-green-700' },
  partial: { label: 'Qisman', cls: 'bg-amber-50 text-amber-700' },
  overdue: { label: "Muddati o'tgan", cls: 'bg-red-50 text-red-700' },
  upcoming: { label: 'Kutilmoqda', cls: 'bg-gray-100 text-gray-500' },
}
const METHOD: Record<string, string> = { cash: 'Naqd', card: 'Karta', bank: 'Bank' }
const dayLabel = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

export default function InstallmentDialog({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null)
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()
  const canEdit = useSavdoPerms()('sales.priceOverride')
  const [editOpen, setEditOpen] = useState(false)

  function load() {
    savdoApi.get(`/installments/${saleId}`)
      .then(r => setD(r.data.data))
      .catch(() => toast.error('Rassrochkani yuklab bo\'lmadi'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [saleId])

  function takePayment() {
    if (!d?.next) return
    // Kechikkan bo'lsa — butun kechikkan summa, aks holda navbatdagi oy
    const amount = d.overdueAmount > 0 ? d.overdueAmount : d.next.amount
    navigate(`/savdo/payments?customerId=${d.customer.id}&saleId=${d.id}&amount=${amount}`)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      {editOpen && d && (
        // Ichki oyna fonini bosish tashqi grafik oynasini yopmasin
        <div onClick={e => e.stopPropagation()}>
        <ConvertInstallmentDialog
          target={{
            id: d.id, documentNumber: d.documentNumber, customerName: d.customer.name, createdAt: d.createdAt,
            terms: { months: d.months, downPayment: d.downPayment, markupPct: d.markupPct, firstDue: d.rows.find(r => r.no === 1)?.dueDate ?? null },
          }}
          onClose={() => setEditOpen(false)}
          onDone={() => { setEditOpen(false); setLoading(true); load() }}
        />
        </div>
      )}
      <div onClick={e => e.stopPropagation()} className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-800">Rassrochka{d ? ` — ${d.customer.name}` : ''}</h2>
            {d && (
              <p className="text-xs text-gray-400">
                <Link to={`/savdo/sales/${d.id}`} className="text-amber-700 hover:underline">{d.documentNumber}</Link>
                {' · '}{formatDate(d.createdAt)} · {d.months} oy{d.markupPct ? ` · ustama ${d.markupPct}%` : ''}
                {d.customer.phone ? ` · ${d.customer.phone}` : ''}
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="overflow-y-auto p-5">
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-700" /></div>
          ) : !d ? (
            <p className="text-center text-sm text-gray-400 py-10">Topilmadi</p>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                <Stat label="Jami" value={fmtMoney(d.total)} />
                <Stat label="To'langan" value={fmtMoney(d.paid)} cls="text-green-700" />
                <Stat label="Qoldiq" value={fmtMoney(d.remaining)} />
                <Stat label="Muddati o'tgan" value={d.overdueAmount ? `${fmtMoney(d.overdueAmount)} · ${d.overdueDays} kun` : '—'} cls={d.overdueAmount ? 'text-red-600' : 'text-gray-400'} />
              </div>
              <div className="flex flex-wrap gap-2 mb-4">
                {!d.closed && (
                  <button onClick={takePayment} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-medium">
                    <Wallet className="w-4 h-4" /> To'lov qabul qilish
                  </button>
                )}
                <button onClick={() => openPrint(`/installments/${d.id}/print`)} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50">
                  <Printer className="w-4 h-4" /> Grafikni chop etish
                </button>
                {canEdit && (
                  <button onClick={() => setEditOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50">
                    <Pencil className="w-4 h-4" /> Shartlarni tuzatish
                  </button>
                )}
                {d.closed && <span className="px-3 py-2 text-sm rounded-lg bg-green-50 text-green-700 font-medium">To'liq yopilgan</span>}
              </div>
              <table className="w-full text-sm mb-5">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Oy</th>
                    <th className="text-left px-3 py-2 font-medium">Sana</th>
                    <th className="text-right px-3 py-2 font-medium">To'lov</th>
                    <th className="text-right px-3 py-2 font-medium">To'landi</th>
                    <th className="text-right px-3 py-2 font-medium">Qoldi</th>
                    <th className="text-left px-3 py-2 font-medium">Holat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {d.rows.map(r => (
                    <tr key={r.no}>
                      <td className="px-3 py-2 text-gray-500">{r.no === 0 ? "Boshlang'ich" : r.no}</td>
                      <td className="px-3 py-2 text-gray-600 savdo-num">{dayLabel(r.dueDate)}</td>
                      <td className="px-3 py-2 text-right savdo-num font-medium">{fmtMoney(r.amount)}</td>
                      <td className="px-3 py-2 text-right savdo-num text-green-700">{r.paid ? fmtMoney(r.paid) : ''}</td>
                      <td className="px-3 py-2 text-right savdo-num">{r.remaining ? fmtMoney(r.remaining) : '—'}</td>
                      <td className="px-3 py-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS[r.status]?.cls}`}>
                          {STATUS[r.status]?.label}{r.daysLate ? ` · ${r.daysLate} kun` : ''}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-sm font-medium text-gray-700 mb-2">To'lovlar tarixi</p>
              {d.payments.length === 0 ? <p className="text-sm text-gray-400">Hali to'lov yo'q</p> : (
                <table className="w-full text-sm"><tbody className="divide-y divide-gray-100">
                  {d.payments.map(p => (
                    <tr key={p.id}>
                      <td className="py-1.5 text-gray-500">{formatDate(p.paidAt)}</td>
                      <td className="py-1.5 text-gray-600">{METHOD[p.method] || p.method}{p.note ? ` · ${p.note}` : ''}</td>
                      <td className="py-1.5 text-right savdo-num text-green-700">+{fmtMoney(p.amount)}</td>
                    </tr>
                  ))}
                </tbody></table>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return (
    <div className="border border-gray-200 rounded-xl p-3">
      <p className="text-xs text-gray-400">{label}</p>
      <p className={`text-base font-semibold savdo-num ${cls || 'text-gray-800'}`}>{value}</p>
    </div>
  )
}
