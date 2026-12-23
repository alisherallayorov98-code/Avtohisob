// "Kelasi hafta nima xavf bor?", "30 574 da nima kutilyapti?" — oldindagi haqidagi savollarga radar javob beradi.
import type { Answer } from '../ask'
import { findVehicles, normalizeQuery } from '../ask'
import { type Ctx, fmtDate } from '../context'
import type { RiskReport } from './types'

const FUTURE = /(xavf|oldindan|bashorat|prognoz|kut(il(yap|ay|mo)|moqda|yapti)|kelasi (hafta|oy|kun)|keyingi (hafta|oy|kun)|yaqin (kun|orada)|nima bo'lishi mumkin|buzilishi mumkin|yo'lga chiq(mas|ar)|to'xtat)/
export const RISK_EXAMPLES = ['Kelasi hafta qanday xavflar bor?', "Qaysi mashinalar yo'lga chiqmasligi kerak?", '{plate} da nima kutilyapti?']

export function answerRisk(question: string, c: Ctx, rep: RiskReport): Answer | null {
  const q = normalizeQuery(question)
  if (!FUTURE.test(q)) return null
  const LEVEL = { stop: 'Hozir', week: '7 kun ichida', month: '30 kun ichida', later: '' }
  const found = findVehicles(q, c.vehicles)
  if (found.length > 1) return null // qaysi mashina — umumiy javobchi aniqlashtiradi
  let rs = rep.risks
  let title = 'Oldindagi xavflar'
  if (found.length === 1) {
    rs = rs.filter(r => r.vehicleId === found[0].id); title = `${found[0].plate} — oldinda nima kutmoqda`
  } else if (/yo'lga chiq|to'xtat/.test(q)) {
    rs = rs.filter(r => r.level === 'stop'); title = "Hozir yo'lga chiqmasligi kerak"
  } else if (/hafta|yaqin/.test(q)) {
    rs = rs.filter(r => r.level !== 'month'); title = '7 kun ichidagi xavflar'
  }
  return {
    understood: true, intent: 'risk', title,
    text: rs.length ? `${rs.length} ta xavf topildi.` : "Kiritilgan ma'lumotlar bo'yicha xavf ko'rinmayapti.",
    ...(rs.length && { table: { columns: ['Mashina', 'Xavf', 'Qachon', 'Nima qilish'], rows: rs.slice(0, 30).map(r => [r.plate || '—', r.title, r.dueAt ? fmtDate(r.dueAt) : LEVEL[r.level], r.todo]) } }),
    links: found.length === 1 ? [{ label: `${found[0].plate} — to'liq dosye`, path: `/insights/vehicle/${found[0].id}` }] : [],
  }
}
