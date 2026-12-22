import toast from 'react-hot-toast'
import ekoApi from './ekoApi'
import { errMsg } from './ekoErrors'

/** useConfirm() natijasi. window.confirm ISHLAMAYDI: yangi tab ochilgach brauzer eski tabdagi savolni ko'rsatmaydi. */
type Ask = (o: { title: string; message: string; confirmLabel: string }) => Promise<unknown>

/** Oyna bosish paytida OLDINDAN ochiladi — so'rovdan keyin ochilsa brauzer bloklaydi. */
function openWindow(): Window | null {
  const w = window.open('', '_blank')
  if (!w) toast.error('Brauzer yangi oynani blokladi — ruxsat bering')
  else w.document.write('Tayyorlanmoqda...')
  return w
}

function show(w: Window, html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  w.location.href = url
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

/** responseType 'text' bo'lgani uchun xato tanasi satr bo'lib keladi */
function parseError(err: any): { code?: string; error?: string } {
  const d = err?.response?.data
  if (typeof d !== 'string') return d ?? {}
  try { return JSON.parse(d) } catch { return {} }
}

/** "Qarzdorlik yo'q" ma'lumotnomasi — bitta tashkilot. */
export async function openClearance(entityId: string, isAdmin: boolean, ask: Ask): Promise<void> {
  const w = openWindow()
  if (!w) return
  const post = (confirm: boolean) =>
    ekoApi.post(`/entities/${entityId}/clearance`, { confirm }, { responseType: 'text' })
  try {
    show(w, (await post(false)).data)
  } catch (err) {
    const e = parseError(err)
    w.close()
    if (e.code !== 'NEEDS_CONFIRM' || !isAdmin) { toast.error(e.error ?? errMsg(err)); return }
    const ok = await ask({
      title: "Qarzi yo'qligini tasdiqlaysizmi?",
      message: `${e.error} Tekshirgan bo'lsangiz, ma'lumotnoma beriladi.`,
      confirmLabel: 'Ha, berilsin',
    })
    if (!ok) return
    // Tasdiq tugmasi bosilgani — yangi oyna ochishga ruxsat beradi
    const w2 = openWindow()
    if (!w2) return
    try { show(w2, (await post(true)).data) } catch (err2) {
      w2.close(); toast.error(parseError(err2).error ?? errMsg(err2))
    }
  }
}

/** Qarzi yo'q barcha tashkilotlar (har biri alohida varaqda, bir martada 300 tagacha). */
export async function openClearanceBulk(ask: Ask): Promise<void> {
  const w = openWindow()
  if (!w) return
  let offset = 0
  try {
    const res = await ekoApi.post('/entities/clearance/bulk', { offset }, { responseType: 'text', timeout: 120_000 })
    show(w, res.data)
    const total = Number(res.headers['x-total-eligible'] ?? 0)
    for (offset = 300; offset < total; offset += 300) {
      const ok = await ask({
        title: 'Keyingi qism',
        message: `Jami ${total} ta. Keyingi qism (${offset + 1}–${Math.min(offset + 300, total)}) ochilsinmi?`,
        confirmLabel: 'Ochish',
      })
      if (!ok) break
      const next = openWindow()
      if (!next) break
      show(next, (await ekoApi.post('/entities/clearance/bulk', { offset }, { responseType: 'text', timeout: 120_000 })).data)
    }
  } catch (err) {
    if (offset === 0) w.close()
    toast.error(parseError(err).error ?? errMsg(err))
  }
}
