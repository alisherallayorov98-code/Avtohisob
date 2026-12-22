import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import axios from 'axios'
import { formatDate } from '../../lib/utils'

// Ochiq sahifa (QR orqali): token qo'shilmaydi, toza axios.
// Saytda nisbiy manzil: QR "www." domenida ochiladi, boshqa domendagi API'ga so'rov CORS'da rad etiladi.
const baseURL = import.meta.env.PROD ? '/api/ekohisob' : 'http://localhost:3001/api/ekohisob'

interface Data {
  valid: boolean
  number?: string
  issuedAt?: string
  asOf?: string
  entityName?: string
  entityStir?: string | null
  stillClear?: boolean | null
  issuerName?: string | null
  issuerPhone?: string | null
}

export default function ClearanceVerifyPage() {
  const { token = '' } = useParams()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    axios.get(`${baseURL}/certificates/verify/${encodeURIComponent(token)}`, { timeout: 15000 })
      .then(r => setData(r.data.data))
      .catch(() => setFailed(true))
  }, [token])

  const row = (k: string, v?: string | null) => v
    ? <div className="flex justify-between gap-4 py-2 border-b border-gray-200"><span>{k}</span><b className="text-right">{v}</b></div>
    : null

  return (
    <main className="min-h-screen bg-white text-black flex justify-center p-4">
      <div className="w-full max-w-md">
        {failed && <p className="text-center mt-10">Tekshirib bo'lmadi. Internetni tekshirib, sahifani yangilang.</p>}
        {!failed && !data && <p className="text-center mt-10">Tekshirilmoqda...</p>}
        {data && !data.valid && (
          <h1 className="text-center text-xl font-bold mt-10 border-4 border-black p-4">Bunday ma'lumotnoma mavjud emas</h1>
        )}
        {data?.valid && (
          <>
            <h1 className="text-center text-xl font-bold mt-6 border-4 border-black p-4">Ma'lumotnoma haqiqiy</h1>
            {data.stillClear === false && (
              <p className="mt-3 border-2 border-dashed border-black p-3 font-semibold">
                Diqqat: berilganidan keyin hisob o'zgargan — hozir shu davr bo'yicha qarz bor.
              </p>
            )}
            <div className="mt-4">
              {row('Raqami', data.number)}
              {row('Berilgan sana', data.issuedAt && formatDate(data.issuedAt))}
              {row('Tashkilot', data.entityName)}
              {row('STIR', data.entityStir)}
              {row('Qarz yo\'q (holat sanasi)', data.asOf && formatDate(data.asOf))}
              {row('Bergan korxona', data.issuerName)}
              {row('Telefon', data.issuerPhone)}
            </div>
          </>
        )}
      </div>
    </main>
  )
}
