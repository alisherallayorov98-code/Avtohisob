import { demoData } from './demo'
import demo from './demoState.json'

const DAY = 86400000

describe('namuna tashkilot', () => {
  const now = demo.last + 37 * DAY + 5 * 3600000, { state: s, audit } = demoData(now, 'Ali "Boss"')
  const rows = Object.values(s).filter(Array.isArray).flat() as any[]
  test("hamma bo'limda yozuv bor, parol yo'q", () => {
    for (const k of ['customers', 'suppliers', 'drivers', 'workers', 'recv_rows', 'sales_rows', 'debt_rows', 'advance_rows', 'cash_rows', 'bank_rows', 'click_rows', 'sklad_rows', 'count_rows', 'supplier_payments', 'salary_payments', 'driver_trips', 'tickets', 'birja_rows', 'bank_pending_rows']) expect({ k, n: s[k].length > 0 }).toEqual({ k, n: true })
    expect(audit.length).toBeGreaterThan(50)
    expect(JSON.stringify(s)).not.toMatch(/password|telegramChatId/)
  })
  test('vaqt ham, sana ham bir xil surilgan, kelajakda yozuv yo\'q', () => {
    expect(rows.every(r => !(r.createdAt > now))).toBe(true)
    const uz = (ts: number) => new Date(ts + 5 * 3600000).toISOString().slice(0, 10).split('-').reverse().join('.')
    expect(s.cash_rows.filter((r: any) => uz(r.createdAt) !== r.date)).toEqual([])
    expect(Math.max(...rows.map(r => r.createdAt || 0))).toBeGreaterThan(now - DAY)
  })
  test("bog'lanishlar uzilmagan", () => {
    const ids = new Set(s.sales_rows.map((r: any) => r.id)), loads = new Set(s.recv_rows.map((r: any) => r.id))
    expect([...s.cash_rows, ...s.bank_rows, ...s.click_rows, ...s.debt_rows].filter((r: any) => r.sourceType === 'sale' && !ids.has(r.sourceId))).toEqual([])
    expect(s.sales_rows.filter((r: any) => r.recvId && !loads.has(r.recvId))).toEqual([])
    expect(s.cash_rows.some((r: any) => r.worker === 'Ali "Boss"')).toBe(true)
  })
})
