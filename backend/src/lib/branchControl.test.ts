import {
  buildAttention, overallVerdict, docState, costSummary, comparablePeriods, kpiTeam, DETAIL_LIMIT, reportPeriods,
} from './branchControl'

describe('branchControl', () => {
  test("faqat count>0, jiddiylik tartibida, tafsilot cheklangan", () => {
    const items = buildAttention({
      kpi_low: { count: 2 },
      docs_expired: { count: 1, details: [{ title: '01A' }] },
      care_overdue: { count: 0 },
      service_overdue: { count: 9, details: Array.from({ length: 9 }, (_, i) => ({ title: `V${i}` })) },
    })
    expect(items.map(i => i.kind)).toEqual(['docs_expired', 'service_overdue', 'kpi_low'])
    expect(items[1].details).toHaveLength(DETAIL_LIMIT)
    expect(items[1].count).toBe(9)
  })

  test("rolga qarab havola almashadi", () => {
    const items = buildAttention({ center_requests: { count: 1 } }, { center_requests: '/insights' })
    expect(items[0].path).toBe('/insights')
  })

  test('umumiy xulosa', () => {
    expect(overallVerdict([]).tone).toBe('ok')
    expect(overallVerdict(buildAttention({ kpi_low: { count: 3 } })).tone).toBe('ok') // info — xavotir emas
    expect(overallVerdict(buildAttention({ care_overdue: { count: 2 } }))).toEqual({ tone: 'warning', text: "2 ta masala e'tibor kutmoqda" })
    expect(overallVerdict(buildAttention({ care_overdue: { count: 2 }, service_overdue: { count: 1 } })).tone).toBe('critical')
  })

  test('hujjat muddati', () => {
    const now = new Date('2026-12-12T00:00:00Z')
    expect(docState(null, now)).toBe('ok')
    expect(docState('2026-12-01', now)).toBe('expired')
    expect(docState('2026-12-20', now)).toBe('expiring')
    expect(docState('2027-03-01', now)).toBe('ok')
  })

  test('xarajat trendi', () => {
    expect(costSummary({ repair: 100, fuel: 50, other: 0 }, { repair: 50, fuel: 50, other: 0 }).changePct).toBe(50)
    expect(costSummary({ repair: 10, fuel: 0, other: 0 }, { repair: 0, fuel: 0, other: 0 }).changePct).toBeNull()
  })

  test("taqqoslash: o'tgan oyning xuddi shu kunlari (UZT)", () => {
    const now = new Date('2026-12-12T07:00:00Z') // UZT 12-dekabr 12:00
    const p = comparablePeriods(now)
    expect(p.cur.start.toISOString()).toBe('2026-11-30T19:00:00.000Z')
    expect(p.prev.start.toISOString()).toBe('2026-10-31T19:00:00.000Z')
    expect(p.prev.end.toISOString()).toBe('2026-11-12T07:00:00.000Z')
  })

  test("taqqoslash: o'tgan oy qisqa bo'lsa oy oxiridan oshmaydi", () => {
    const now = new Date('2027-03-31T10:00:00Z')
    const p = comparablePeriods(now)
    expect(p.prev.end.toISOString()).toBe('2027-02-28T19:00:00.000Z')
  })

  test("hisobot davri: o'tgan oy — to'liq, joriy — shu kungacha", () => {
    const now = new Date('2026-12-12T07:00:00Z')
    const past = reportPeriods('2026-11', now)
    expect(past.partial).toBe(false)
    expect(past.cur.start.toISOString()).toBe('2026-10-31T19:00:00.000Z')
    expect(past.cur.end.toISOString()).toBe('2026-11-30T19:00:00.000Z')
    expect(past.prev.start.toISOString()).toBe('2026-09-30T19:00:00.000Z')
    // Yanvar → o'tgan yil dekabri
    expect(reportPeriods('2026-01', now).prev.start.toISOString()).toBe('2025-11-30T19:00:00.000Z')
    expect(reportPeriods('2026-12', now).partial).toBe(true)
  })

  test('jamoa KPI', () => {
    expect(kpiTeam([{ score: 80 }, { score: 40 }, { score: null }])).toEqual({ count: 3, scored: 2, avg: 60, low: 1 })
    expect(kpiTeam([]).avg).toBeNull()
  })
})
