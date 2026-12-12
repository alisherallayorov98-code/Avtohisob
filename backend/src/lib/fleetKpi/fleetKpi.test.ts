import { achievementPercent, computeScore, validateIndicatorSettings } from './score'
import { monthBounds, dayKey, asOfFor, decideClose, isValidMonth, dayDiff } from './period'
import { mechanicMetrics, driverMetrics, isOldPartOverdue, METRICS, getMetric } from './metrics'

describe('fleetKpi/score', () => {
  test('higher: qiymat/maqsad, cap bilan', () => {
    expect(achievementPercent(45, 90, 'higher')).toBe(50)
    expect(achievementPercent(200, 100, 'higher')).toBe(120)
    expect(achievementPercent(0, 0, 'higher')).toBe(0)
  })

  test("lower: maqsadgacha 100, maqsad×2 da 0", () => {
    expect(achievementPercent(2, 2, 'lower')).toBe(100)
    expect(achievementPercent(3, 2, 'lower')).toBe(50)
    expect(achievementPercent(4, 2, 'lower')).toBe(0)
    expect(achievementPercent(9, 2, 'lower')).toBe(0)
    // maqsad 0: bitta ortiqcha — 0
    expect(achievementPercent(1, 0, 'lower')).toBe(0)
  })

  test("ma'lumoti yo'q ko'rsatkich hisobdan chiqadi, vaznlar qayta taqsimlanadi", () => {
    const r = computeScore([
      { metric: 'a', weight: 50, target: 100, direction: 'higher', value: 100 },
      { metric: 'b', weight: 50, target: 100, direction: 'higher', value: null },
    ])
    expect(r.score).toBe(100)
    expect(r.missingCount).toBe(1)
    expect(r.items[1].excluded).toBe(true)
  })

  test('vaznli o\'rtacha', () => {
    const r = computeScore([
      { metric: 'a', weight: 75, target: 100, direction: 'higher', value: 100 },
      { metric: 'b', weight: 25, target: 100, direction: 'higher', value: 0 },
    ])
    expect(r.score).toBe(75)
  })

  test("hech narsa hisoblanmasa — ball null (0 emas)", () => {
    const r = computeScore([{ metric: 'a', weight: 50, target: 1, direction: 'higher', value: null }])
    expect(r.score).toBeNull()
  })

  test('sozlama tekshiruvi', () => {
    expect(validateIndicatorSettings({ weight: 20, target: 5 }, 'higher')).toBeNull()
    expect(validateIndicatorSettings({ weight: 120, target: 5 }, 'higher')).not.toBeNull()
    expect(validateIndicatorSettings({ weight: 20, target: 0 }, 'higher')).not.toBeNull()
    expect(validateIndicatorSettings({ weight: 20, target: 0 }, 'lower')).toBeNull()
  })
})

describe('fleetKpi/period', () => {
  test('oy chegarasi UTC+5', () => {
    const { start, end } = monthBounds('2026-12')
    expect(start.toISOString()).toBe('2026-11-30T19:00:00.000Z')
    expect(end.toISOString()).toBe('2026-12-31T19:00:00.000Z')
  })

  test('kun kaliti UZT', () => {
    expect(dayKey('2026-12-11T20:00:00Z')).toBe('2026-12-12')
    expect(dayDiff('2026-12-10', '2026-12-12')).toBe(2)
  })

  test('asOf: o\'tgan oy — oy oxiri, joriy — hozir', () => {
    const now = new Date('2026-12-12T08:00:00Z')
    expect(asOfFor('2026-11', now).toISOString()).toBe(monthBounds('2026-11').end.toISOString())
    expect(asOfFor('2026-12', now)).toBe(now)
  })

  test('faqat o\'tgan oy yopiladi', () => {
    expect(decideClose({ month: '2026-12', currentMonth: '2026-12', alreadyClosed: false }).ok).toBe(false)
    expect(decideClose({ month: '2026-11', currentMonth: '2026-12', alreadyClosed: false }).ok).toBe(true)
    expect(decideClose({ month: '2026-11', currentMonth: '2026-12', alreadyClosed: true }).ok).toBe(false)
    expect(isValidMonth('2026-13')).toBe(false)
  })
})

describe('fleetKpi/metrics — mexanik', () => {
  const asOf = new Date('2026-12-31T19:00:00Z')
  const rec = (inst: string, created: string, status = 'approved', ev = 1) =>
    ({ installationDate: inst, createdAt: created, status, evidenceCount: ev })

  test("o'z vaqtida: ta'mirdan 2 kun ichida", () => {
    const m = mechanicMetrics([
      rec('2026-12-01T00:00:00Z', '2026-12-01T10:00:00Z'),
      rec('2026-12-01T00:00:00Z', '2026-12-03T10:00:00Z'),
      rec('2026-12-01T00:00:00Z', '2026-12-04T10:00:00Z'), // 3 kun — kech
      rec('2026-12-01T00:00:00Z', '2026-12-20T10:00:00Z', 'approved', 0), // kech, dalilsiz
    ], [], asOf)
    expect(m.records_count).toBe(4)
    expect(m.on_time_rate).toBe(50)
    expect(m.evidence_rate).toBe(75)
  })

  test("rad etilgan sanalmaydi, lekin rad ulushiga kiradi; qaytarib olingan — umuman yo'q", () => {
    const m = mechanicMetrics([
      rec('2026-12-01T00:00:00Z', '2026-12-01T10:00:00Z'),
      rec('2026-12-01T00:00:00Z', '2026-12-01T10:00:00Z', 'rejected'),
      rec('2026-12-01T00:00:00Z', '2026-12-01T10:00:00Z', 'withdrawn'),
    ], [], asOf)
    expect(m.records_count).toBe(1)
    expect(m.rejected_rate).toBe(50)
  })

  test("ta'mir yo'q — ulushlar null (jazo yo'q), soni 0", () => {
    const m = mechanicMetrics([], [], asOf)
    expect(m.records_count).toBe(0)
    expect(m.on_time_rate).toBeNull()
    expect(m.evidence_rate).toBeNull()
    expect(m.rejected_rate).toBeNull()
  })

  test('eski qism: 7 kun muhlat, topshirilgani hisoblanmaydi', () => {
    const asOf2 = new Date('2026-12-20T00:00:00Z')
    expect(isOldPartOverdue({ createdAt: '2026-12-15T00:00:00Z', status: 'open' }, asOf2)).toBe(false)
    expect(isOldPartOverdue({ createdAt: '2026-12-01T00:00:00Z', status: 'open' }, asOf2)).toBe(true)
    expect(isOldPartOverdue({ createdAt: '2026-12-01T00:00:00Z', status: 'rejected' }, asOf2)).toBe(true)
    expect(isOldPartOverdue({ createdAt: '2026-12-01T00:00:00Z', status: 'submitted', submittedAt: '2026-12-05T00:00:00Z' }, asOf2)).toBe(false)
    // O'tgan oy holati: keyinroq topshirilgan bo'lsa, oy oxirida hali qarz edi
    expect(isOldPartOverdue({ createdAt: '2026-12-01T00:00:00Z', status: 'cleared', submittedAt: '2026-12-25T00:00:00Z', approvedAt: '2026-12-26T00:00:00Z' }, asOf2)).toBe(true)
    // Admin kech tasdiqlasa — xodim topshirgan sana hisoblanadi
    expect(isOldPartOverdue({ createdAt: '2026-12-01T00:00:00Z', status: 'cleared', submittedAt: '2026-12-05T00:00:00Z', approvedAt: '2026-12-25T00:00:00Z' }, asOf2)).toBe(false)
  })
})

describe('fleetKpi/metrics — haydovchi', () => {
  test('parvarish: bugungisi hisobga kirmaydi, kechirilgani chiqadi, 1 kun muhlat', () => {
    const asOf = new Date('2026-12-12T08:00:00Z') // UZT 12-dekabr
    const m = driverMetrics([
      { dueDate: '2026-12-03', status: 'done', submittedAt: '2026-12-03T09:00:00Z' }, // o'z vaqtida
      { dueDate: '2026-12-06', status: 'done', submittedAt: '2026-12-07T09:00:00Z' }, // +1 kun — o'z vaqtida
      { dueDate: '2026-12-09', status: 'done', submittedAt: '2026-12-11T09:00:00Z' }, // kech
      { dueDate: '2026-12-10', status: 'pending' },                                      // bajarilmagan
      { dueDate: '2026-12-05', status: 'skipped' },                                      // kechirilgan
      { dueDate: '2026-12-12', status: 'pending' },                                      // bugun — hali vaqt bor
    ], [], asOf)
    expect(m.care_done_rate).toBe(75)
    expect(m.care_on_time_rate).toBe(50)
  })

  test("yoqilg'i: litr bo'yicha vaznli, tejamkorlik 0 deb olinadi, ma'lumot yo'q — null", () => {
    const asOf = new Date('2026-12-12T08:00:00Z')
    expect(driverMetrics([], [], asOf).fuel_over_pct).toBeNull()
    expect(driverMetrics([], [{ overPct: null, liters: 500 }], asOf).fuel_over_pct).toBeNull()
    const m = driverMetrics([], [{ overPct: 20, liters: 300 }, { overPct: -10, liters: 100 }], asOf)
    expect(m.fuel_over_pct).toBe(15)
    expect(m.care_done_rate).toBeNull()
  })

  test("katalog: har ko'rsatkich noyob, getMetric rol bo'yicha", () => {
    const keys = METRICS.map(m => `${m.role}:${m.key}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect(getMetric('driver', 'on_time_rate')).toBeUndefined()
    expect(getMetric('mechanic', 'on_time_rate')?.direction).toBe('higher')
  })
})
