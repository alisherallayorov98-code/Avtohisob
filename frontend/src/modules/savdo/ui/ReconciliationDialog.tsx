import { useState, useEffect } from 'react'
import { X, Loader2, Printer, Download } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import DateRangeFilter from './DateRangeFilter'
import { openPrint, downloadFile, fmtMoney } from '../lib/docs'
import { formatDate } from '../../../lib/utils'

// Mijoz bilan akt-sverka: davr bo'yicha sotuv (debet) va to'lov (kredit), qoldiq.
// Hisob serverda (lib/savdoReconciliation.ts).

interface Row { at: string; kind: 'sale' | 'payment'; doc: string; note: string; debit: number; credit: number; balance: number }
interface Recon { opening: number; debit: number; credit: number; closing: number; rows: Row[] }

export default function ReconciliationDialog({ customer, onClose }: { customer: { id: string; name: string }; onClose: () => void }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [r, setR] = useState<Recon | null>(null)
  const [loading, setLoading] = useState(true)
  const params = { ...(from && { from }), ...(to && { to }) }
  const base = `/customers/${customer.id}/reconciliation`

  useEffect(() => {
    setLoading(true)
    savdoApi.get(base, { params })
      .then(res => setR(res.data.data))
      .catch(err => toast.error(err?.response?.data?.error || 'Akt-sverkani yuklab bo\'lmadi'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer.id, from, to])

  const bal = (n: number) => n < 0 ? `${fmtMoney(-n)} (avans)` : fmtMoney(n)

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800">Akt-sverka — {customer.name}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-gray-100">
          <DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} />
          <div className="ml-auto flex gap-2">
            <button onClick={() => openPrint(`${base}/print`, params)} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-medium">
              <Printer className="w-4 h-4" /> Chop etish
            </button>
            <button onClick={() => downloadFile(`${base}/export.xlsx`, 'akt-sverka.xlsx', params)} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50">
              <Download className="w-4 h-4" /> Excel
            </button>
          </div>
        </div>
        <div className="overflow-y-auto p-5">
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-700" /></div>
          ) : !r ? null : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                {[['Boshlang\'ich qoldiq', bal(r.opening)], ['Sotildi (debet)', fmtMoney(r.debit)], ['To\'landi (kredit)', fmtMoney(r.credit)], ['Yakuniy qoldiq', bal(r.closing)]].map(([l, v]) => (
                  <div key={l} className="border border-gray-200 rounded-xl p-3">
                    <p className="text-xs text-gray-400">{l}</p>
                    <p className="text-base font-semibold savdo-num text-gray-800">{v}</p>
                  </div>
                ))}
              </div>
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Sana</th>
                    <th className="text-left px-3 py-2 font-medium">Mazmun</th>
                    <th className="text-left px-3 py-2 font-medium">Hujjat</th>
                    <th className="text-right px-3 py-2 font-medium">Debet</th>
                    <th className="text-right px-3 py-2 font-medium">Kredit</th>
                    <th className="text-right px-3 py-2 font-medium">Qoldiq</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {r.rows.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-400">Davrda harakat yo'q</td></tr>
                  ) : r.rows.map((x, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{formatDate(x.at)}</td>
                      <td className="px-3 py-2 text-gray-700">{x.note}</td>
                      <td className="px-3 py-2 text-gray-500">{x.doc || '—'}</td>
                      <td className="px-3 py-2 text-right savdo-num">{x.debit ? fmtMoney(x.debit) : ''}</td>
                      <td className="px-3 py-2 text-right savdo-num text-green-700">{x.credit ? fmtMoney(x.credit) : ''}</td>
                      <td className="px-3 py-2 text-right savdo-num font-medium">{fmtMoney(x.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-gray-400 mt-3">Qoldiq musbat — mijozning qarzi, manfiy — mijozning avansi. Bekor qilingan sotuv va to'lovlar kiritilmaydi.</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
