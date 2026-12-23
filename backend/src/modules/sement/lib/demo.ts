// Namuna ma'lumotli yangi tashkilot (sinab ko'rish uchun). Ma'lumot o'ylab topilgan va dasturning o'z kodi bilan yozilgan:
// frontend/src/modules/sement/lib/testing/demo.js → demoState.json. Bu yerda faqat sanalar bugunga suriladi.
import demo from './demoState.json'
import { State } from './stateMerge'

const DAY = 86400000
const two = (n: number) => String(n).padStart(2, '0')

export function demoData(now: number, adminName: string): { state: State; audit: any[] } {
  // Faqat butun kunlarga suriladi va kelajakdagi yozuv qolmaydi
  const days = Math.floor((now - demo.last) / DAY)
  const text = JSON.stringify({ state: demo.state, audit: demo.audit })
    .replace(/(?<!\d)1[78]\d{11}(?!\d)/g, x => String(Number(x) + days * DAY))
    .replace(/(?<!\d)(\d{2})\.(\d{2})\.(20\d{2})(?!\d)/g, (_, d, m, y) => {
      const t = new Date(Date.UTC(+y, +m - 1, +d + days))
      return `${two(t.getUTCDate())}.${two(t.getUTCMonth() + 1)}.${t.getUTCFullYear()}`
    })
    .replace(/"Rahbar"/g, () => JSON.stringify(adminName))
  return JSON.parse(text)
}
