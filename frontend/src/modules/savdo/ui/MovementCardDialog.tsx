import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { X, Loader2, Download, AlertTriangle } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import DateRangeFilter from './DateRangeFilter'
import { downloadFile, fmtQty } from '../lib/docs'
import { formatDateTime } from '../../../lib/utils'

// Mahsulot harakati kartochkasi: kirim/sotuv/ko'chirish/inventarizatsiya xronologiyasi
// va har qatordan keyingi qoldiq. Hisob serverda (lib/productMovements.ts), bu yerda faqat ko'rsatiladi.

interface Row {
  at: string
  type: string
  label: string
  qty: number
  balance: number
  doc: string
  party?: string | null
  warehouseName: string
  ref?: { kind: 'sale' | 'purchase_doc'; id: string } | null
}
interface Card {
  product: { id: string; name: string; sku: string; unit: string }
  opening: number
  inQty: number
  outQty: number
  closing: number
  rows: Row[]
  systemQty: number
  mismatch: number
}

export default function MovementCardDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const [card, setCard] = useState<Card | null>(null)
  const [loading, setLoading] = useState(true)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [warehouses, setWarehouses] = useState<{ id: string; name: string }[]>([])

  useEffect(() => {
    savdoApi.get('/warehouses/options').then(r => setWarehouses(r.data.data ?? [])).catch(() => {})
  }, [])

  const params = { ...(from && { from }), ...(to && { to }), ...(warehouseId && { warehouseId }) }

  useEffect(() => {
    setLoading(true)
    savdoApi.get(`/products/${productId}/movements`, { params })
      .then(r => setCard(r.data.data))
      .catch(() => toast.error('Harakat kartochkasini yuklab bo\'lmadi'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, from, to, warehouseId])

  const stats = card ? [
    { label: 'Boshlang\'ich qoldiq', value: fmtQty(card.opening) },
    { label: 'Kirim', value: `+${fmtQty(card.inQty)}`, cls: 'text-green-700' },
    { label: 'Chiqim', value: `−${fmtQty(card.outQty)}`, cls: 'text-red-600' },
    { label: 'Yakuniy qoldiq', value: fmtQty(card.closing) },
  ] : []

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} className="bg-white rounded-xl shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-800">Harakat kartochkasi{card ? ` — ${card.product.name}` : ''}</h2>
            {card && <p className="text-xs text-gray-400">{card.product.sku} · birlik: {card.product.unit}</p>}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-gray-100">
          <DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} />
          <select value={warehouseId} onChange={e => setWarehouseId(e.target.value)}
            className="px-2.5 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
            <option value="">Barcha omborlar</option>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <button onClick={() => downloadFile(`/products/${productId}/movements/export.xlsx`, 'harakat-kartochkasi.xlsx', params)}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50">
            <Download className="w-4 h-4" /> Excel
          </button>
        </div>

        <div className="overflow-y-auto p-5">
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-amber-700" /></div>
          ) : !card ? (
            <p className="text-center text-sm text-gray-400 py-10">Topilmadi</p>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                {stats.map(s => (
                  <div key={s.label} className="border border-gray-200 rounded-xl p-3">
                    <p className="text-xs text-gray-400">{s.label}</p>
                    <p className={`text-lg font-semibold savdo-num ${s.cls || 'text-gray-800'}`}>{s.value}</p>
                  </div>
                ))}
              </div>
              {card.mismatch !== 0 && !warehouseId && (
                <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-4 text-sm text-amber-800">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  Harakatlar bo'yicha qoldiq tizimdagi qoldiqdan ({fmtQty(card.systemQty)}) {fmtQty(Math.abs(card.mismatch))} ga
                  {card.mismatch > 0 ? ' ko\'p' : ' kam'}. Eski yoki qo'lda tuzatilgan yozuv bo'lishi mumkin — inventarizatsiya qiling.
                </div>
              )}
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Sana</th>
                    <th className="text-left px-3 py-2 font-medium">Amal</th>
                    <th className="text-left px-3 py-2 font-medium">Hujjat</th>
                    <th className="text-left px-3 py-2 font-medium">Kontragent</th>
                    <th className="text-left px-3 py-2 font-medium">Ombor</th>
                    <th className="text-right px-3 py-2 font-medium">Miqdor</th>
                    <th className="text-right px-3 py-2 font-medium">Qoldiq</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {card.rows.length === 0 ? (
                    <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-400">Bu davrda harakat yo'q</td></tr>
                  ) : card.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{formatDateTime(r.at)}</td>
                      <td className="px-3 py-2 text-gray-700">{r.label}</td>
                      <td className="px-3 py-2">
                        {r.ref?.kind === 'sale'
                          ? <Link to={`/savdo/sales/${r.ref.id}`} className="text-amber-700 hover:underline">{r.doc}</Link>
                          : <span className="text-gray-600">{r.doc || '—'}</span>}
                      </td>
                      <td className="px-3 py-2 text-gray-500">{r.party || '—'}</td>
                      <td className="px-3 py-2 text-gray-500">{r.warehouseName || '—'}</td>
                      <td className={`px-3 py-2 text-right savdo-num font-medium ${r.qty >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                        {r.qty > 0 ? '+' : ''}{fmtQty(r.qty)}
                      </td>
                      <td className="px-3 py-2 text-right savdo-num text-gray-800">{fmtQty(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
