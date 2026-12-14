import { useState } from 'react'
import { Truck, X } from 'lucide-react'
import { openPrint } from '../lib/docs'

// Haydovchiga topshirish: F.I.O. + mashina raqami → "Yuklash dalolatnomasi" (2 nusxa) chop etiladi,
// haydovchi tovar nomi va miqdorini sanab, qog'ozda imzolaydi. Ma'lumot serverda saqlanmaydi;
// oxirgi kiritilgan haydovchi shu brauzerda eslab qolinadi (bir haydovchi ko'p reys qiladi).

const KEY = 'savdo_last_driver_v1'
const inp = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-600'

interface Props { saleId: string; documentNumber: string; onClose: () => void }

export default function LoadingActDialog({ saleId, documentNumber, onClose }: Props) {
  const last = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })()
  const [driver, setDriver] = useState<string>(last.driver || '')
  const [plate, setPlate] = useState<string>(last.plate || '')
  const [phone, setPhone] = useState<string>(last.phone || '')
  const [destination, setDestination] = useState('')

  function print(e: React.FormEvent) {
    e.preventDefault()
    try { localStorage.setItem(KEY, JSON.stringify({ driver, plate, phone })) } catch { /* ignore */ }
    openPrint(`/sales/${saleId}/loading-act`, {
      ...(driver.trim() && { driver: driver.trim() }), ...(plate.trim() && { plate: plate.trim() }),
      ...(phone.trim() && { phone: phone.trim() }), ...(destination.trim() && { destination: destination.trim() }),
    })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <form onSubmit={print} onClick={e => e.stopPropagation()} className="bg-white rounded-xl w-full max-w-md p-5 space-y-3 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Truck className="w-5 h-5 text-amber-700" /> Haydovchiga topshirish</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-gray-500">
          {documentNumber} bo'yicha <b>yuklash dalolatnomasi</b> chop etiladi (2 nusxa, narxsiz): tovar nomi, miqdori va
          "tekshirildi" katakchasi. Haydovchi sanab, imzolaydi. Bo'sh qoldirilgan maydon qo'lda yoziladi.
        </p>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Haydovchi F.I.O.</label>
          <input autoFocus className={inp} value={driver} onChange={e => setDriver(e.target.value)} placeholder="Masalan: Karimov Aziz" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="block text-xs font-medium text-gray-600 mb-1">Mashina raqami</label>
            <input className={`${inp} uppercase`} value={plate} onChange={e => setPlate(e.target.value)} placeholder="01 A 123 BC" /></div>
          <div><label className="block text-xs font-medium text-gray-600 mb-1">Telefon</label>
            <input className={inp} value={phone} onChange={e => setPhone(e.target.value)} placeholder="+998..." /></div>
        </div>
        <div><label className="block text-xs font-medium text-gray-600 mb-1">Manzil (ixtiyoriy — bo'sh bo'lsa mijoz manzili)</label>
          <input className={inp} value={destination} onChange={e => setDestination(e.target.value)} /></div>
        <div className="flex gap-2 justify-end pt-1">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm text-gray-500">Bekor</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-sm font-medium">Dalolatnomani chop etish</button>
        </div>
      </form>
    </div>
  )
}
