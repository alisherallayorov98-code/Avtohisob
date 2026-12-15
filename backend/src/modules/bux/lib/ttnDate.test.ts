import { addDays, daysBetween, planTtnDate, checkTtnDate, backdateLimit, lateDaysOf } from './ttnDate'

describe('ttnDate', () => {
  const today = '2026-12-15'

  it('sana arifmetikasi oy/yil chegarasidan o\'tadi', () => {
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysBetween('2026-11-30', today)).toBe(15)
    expect(backdateLimit(today, 5)).toBe('2026-12-10')
  })

  it('chegara ichidagi faktura — o\'z sanasi', () => {
    expect(planTtnDate('2026-12-13', today)).toEqual({ date: '2026-12-13', late: false, lateDays: 0, future: false })
    expect(planTtnDate('2026-12-10', today).date).toBe('2026-12-10') // aynan 5 kun — ruxsat
    expect(planTtnDate(today, today).date).toBe(today)
  })

  it('eski faktura — bugungi sana + kechikkan belgisi', () => {
    expect(planTtnDate('2026-12-09', today)).toEqual({ date: today, late: true, lateDays: 6, future: false })
    expect(planTtnDate('2026-11-30', today)).toEqual({ date: today, late: true, lateDays: 15, future: false })
  })

  it('kelajakdagi faktura', () => {
    expect(planTtnDate('2026-12-16', today).future).toBe(true)
    expect(checkTtnDate('2026-12-16', '2026-12-16', today).error).toMatch(/kelajakda/)
  })

  it('qo\'lda tanlangan sana tekshiruvi', () => {
    expect(checkTtnDate('2026-12-13', '2026-12-12', today).error).toMatch(/oldin/)
    expect(checkTtnDate('2026-12-13', '2026-12-16', today).error).toMatch(/kelajakda/)
    expect(checkTtnDate('2026-12-13', '2026-12-14', today)).toEqual({ error: null, backdated: false, lateDays: 0 })
    // mijoz rozi — eski faktura o'z sanasi bilan: ruxsat, lekin tasdiq kerak
    expect(checkTtnDate('2026-11-30', '2026-11-30', today)).toEqual({ error: null, backdated: true, lateDays: 15 })
    expect(checkTtnDate('2026-11-30', today, today)).toEqual({ error: null, backdated: false, lateDays: 15 })
  })

  it('chegara sozlanadi', () => {
    expect(planTtnDate('2026-12-09', today, 7).late).toBe(false)
    expect(lateDaysOf('2026-12-09', today, 7)).toBe(0)
    expect(planTtnDate('2026-12-14', today, 0)).toMatchObject({ date: today, late: true, lateDays: 1 })
  })
})
