import { useState, useEffect } from 'react'
import { X, Loader2, Search } from 'lucide-react'
import toast from 'react-hot-toast'
import savdoApi from '../lib/savdoApi'
import { fmtMoney } from '../lib/docs'
import { formatDate } from '../../../lib/utils'

// Mavjud qarz sotuvini rassrochkaga o'tkazish (tizimga "qarzga" deb kiritilgan, aslida bo'lib
// to'lashga sotilganlar) yoki rassrochka shartlarini tuzatish. To'lov yozilmaydi — sotuvga avval
// kiritilgan to'lovlar grafik oylarini eng eskisidan o'zi yopadi.

export interface ConvertTarget {
  id: string
  documentNumber: string
  customerName: string
  createdAt: string
  /** Hozirgi shartlar (tuzatishda) */
  terms?: { months: number; downPayment: number; markupPct: number; firstDue?: string | null }
}

interface Candidate {
  id: string; documentNumber: string; createdAt: string; total: number; paid: number; balance: number
  customer: { id: string; name: string; phone: string | null }
}

const inp = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600'

export default function ConvertInstallmentDialog({ target, onClose, onDone }: { target?: ConvertTarget; onClose: () => void; onDone: (saleId: string) => void }) {
  const [picked, setPicked] = useState<ConvertTarget | null>(target ?? null)
  const [search, setSearch] = useState('')
  const [list, setList] = useState<Candidate[]>([])
  const [loading, setLoading] = useState(false)
  const t = target?.terms
  const [months, setMonths] = useState(t ? String(t.months) : '6')
  const [down, setDown] = useState(t?.downPayment ? String(t.downPayment) : '')
  const [markup, setMarkup] = useState(t?.markupPct ? String(t.markupPct) : '')
  const [firstDue, setFirstDue] = useState(t?.firstDue ?? '')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (picked) return
    setLoading(true)
    const h = setTimeout(() => {
      savdoApi.get('/installments/candidates', { params: search.trim() ? { search: search.trim() } : {} })
        .then(r => setList(r.data.data ?? []))
        .catch(err => toast.error(err?.response?.data?.error || 'Sotuvlarni yuklab bo\'lmadi'))
        .finally(() => setLoading(false))
    }, 300)
    return () => clearTimeout(h)
  }, [search, picked])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!picked) return
    if (!(Number(months) >= 1)) { toast.error('Oylar sonini kiriting'); return }
    if (!firstDue) { toast.error("1-oylik to'lov sanasini kiriting (shartnomadagi sana)"); return }
    setSaving(true)
    try {
      await savdoApi.post(`/installments/convert/${picked.id}`, {
        months: Number(months), downPayment: Number(down) || 0, markupPct: Number(markup) || 0, firstDue, reason: reason.trim() || null,
      })
      toast.success(target?.terms ? "Rassrochka shartlari yangilandi" : "Sotuv rassrochkaga o'tkazildi")
      onDone(picked.id)
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Xato yuz berdi')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800">{target?.terms ? 'Rassrochka shartlarini tuzatish' : "Mavjud sotuvni rassrochkaga o'tkazish"}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="overflow-y-auto p-5">
          {!picked ? (
            <>
              <p className="text-sm text-gray-500 mb-3">
                Ilgari "Qarzga" deb kiritilgan, aslida rassrochkaga sotilgan sotuvni tanlang. Faqat qoldig'i bor sotuvlar ko'rsatiladi.
              </p>
              <div className="relative mb-3">
                <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-2.5" />
                <input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder="Mijoz, telefon yoki sotuv №" className={`${inp} pl-8`} />
              </div>
              {loading ? (
                <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-amber-700" /></div>
              ) : list.length === 0 ? (
                <p className="text-center text-sm text-gray-400 py-8">Qoldig'i bor qarz sotuvi topilmadi</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Mijoz</th>
                      <th className="text-left px-3 py-2 font-medium">Sotuv</th>
                      <th className="text-right px-3 py-2 font-medium">Jami</th>
                      <th className="text-right px-3 py-2 font-medium">To'langan</th>
                      <th className="text-right px-3 py-2 font-medium">Qoldiq</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {list.map(c => (
                      <tr key={c.id} className="cursor-pointer hover:bg-amber-50/50"
                        onClick={() => setPicked({ id: c.id, documentNumber: c.documentNumber, customerName: c.customer.name, createdAt: c.createdAt })}>
                        <td className="px-3 py-2"><span className="font-medium text-gray-800">{c.customer.name}</span>
                          {c.customer.phone && <span className="block text-xs text-gray-400">{c.customer.phone}</span>}</td>
                        <td className="px-3 py-2 text-gray-500">{c.documentNumber}<span className="block text-xs text-gray-400">{formatDate(c.createdAt)}</span></td>
                        <td className="px-3 py-2 text-right savdo-num">{fmtMoney(c.total)}</td>
                        <td className="px-3 py-2 text-right savdo-num text-green-700">{fmtMoney(c.paid)}</td>
                        <td className="px-3 py-2 text-right savdo-num font-medium">{fmtMoney(c.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2 text-sm">
                <span><b>{picked.customerName}</b> · {picked.documentNumber} · {formatDate(picked.createdAt)}</span>
                {!target && <button type="button" onClick={() => setPicked(null)} className="text-amber-700 hover:underline text-xs">Boshqa sotuv</button>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Muddat, oy</label>
                  <input type="number" min="1" max="60" step="1" value={months} onChange={e => setMonths(e.target.value)} className={inp} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">1-oylik to'lov sanasi (shartnoma bo'yicha)</label>
                  <input type="date" value={firstDue} onChange={e => setFirstDue(e.target.value)} className={inp} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Boshlang'ich to'lov (kelishilgan)</label>
                  <input type="number" min="0" step="any" value={down} onChange={e => setDown(e.target.value)} placeholder="0" className={inp} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Ustama, %</label>
                  <input type="number" min="0" max="100" step="any" value={markup} onChange={e => setMarkup(e.target.value)} placeholder="0" className={inp} />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Izoh (audit jurnaliga yoziladi, ixtiyoriy)</label>
                <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Masalan: qog'oz shartnoma № 15 bo'yicha" className={inp} />
              </div>
              <div className="text-xs text-gray-500 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                <p>• Sotuvga ilgari kiritilgan to'lovlar grafikning eng eski oylarini <b>avtomatik yopadi</b> — qayta kiritmang.</p>
                <p>• Boshlang'ich to'lov yoki oylik to'lov olingan-u, tizimga kiritilmagan bo'lsa — "To'lov / Qarz" bo'limida shu sotuvga kiriting.</p>
                <p>• Narx ichida ustama allaqachon bo'lsa, ustamani <b>0</b> qoldiring (aks holda summa ikki marta oshadi).</p>
                <p>• Tovar, qoldiq va sotuv sanasi o'zgarmaydi.</p>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50">Yopish</button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-medium disabled:opacity-60">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : target?.terms ? 'Saqlash' : "Rassrochkaga o'tkazish"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
