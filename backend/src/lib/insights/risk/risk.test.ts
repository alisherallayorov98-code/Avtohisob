import { buildCtx } from '../context'
import { DEFAULT_THRESHOLDS } from '../thresholds'
import type { FindingOut, IntervalSnap, MaintSnap, Snapshot, VehicleSnap } from '../types'
import { buildRiskReport, riskFingerprint } from './index'
import { lifespan } from './lifespan'
import { decideOutcome, trackRecord } from './outcomes'
import { renewedAt } from './detectors'
import { answerRisk } from './askRisk'

const NOW = new Date('2026-12-23T07:00:00.000Z')
const DAY = 86400000
const ago = (d: number) => new Date(NOW.getTime() - d * DAY)
const snap = (p: Partial<Snapshot> = {}): Snapshot => ({
  now: NOW, thresholds: DEFAULT_THRESHOLDS,
  org: { gpsConnected: true, gpsSyncError: null, gpsTokenExpiresAt: null, oilIntervalKm: 7000, fuelDistanceMode: 'gps' },
  branches: [], vehicles: [], maintenance: [], pendingMaintenance: [], engine: [], intervals: [], serviceRecords: [], fuel: [], dailyKm: [],
  fuelAnomalies: [], inspections: [], warranties: [], tires: [], tireDeductions: [], tireTrackingVehicleIds: [],
  inventory: [], receipts: [], shippedBatches: [], pendingRequests: [], pendingReturns: [], oldDebts: [], suppliers: [],
  waybills: [], expenses: [], budgets: [], fuelImports: [], fuelPrices: [], ...p,
})
const veh = (id: string, p: Partial<VehicleSnap> = {}): VehicleSnap => ({
  id, plate: `30 ${id} OBA`, brand: 'ISUZU', model: 'NPR', year: 2018, fuelType: 'diesel', branchId: 'b1', purchaseDate: null, mileage: 150000,
  status: 'active', notes: null, insuranceExpiry: null, techInspectionExpiry: null, gpsUnitName: `u${id}`, lastGpsSignal: ago(0), fuelNorm: 20,
  tankCapacity: 150, fuelSensorName: null, lastFuelUpdate: null, oilIntervalKm: null, createdAt: new Date('2025-01-01'), ...p,
})
const km = (vid: string, perDay: number, days = 60) => Array.from({ length: days }, (_, i) => ({ vehicleId: vid, day: new Date(NOW.getTime() - i * DAY + 5 * 3600000).toISOString().slice(0, 10), km: perDay }))
const oil = (vid: string, p: Partial<IntervalSnap> = {}): IntervalSnap => ({
  vehicleId: vid, serviceType: 'oil_change', intervalKm: 7000, intervalDays: 180, warningKm: 500, lastServiceKm: 100000, lastServiceDate: ago(60),
  nextDueKm: 107000, nextDueDate: new Date(NOW.getTime() + 120 * DAY), serviceOdometerKm: 144500, ...p,
})
const maint = (id: string, vehicleId: string, date: Date, names: string[], p: Partial<MaintSnap> = {}): MaintSnap => ({
  id, vehicleId, date, mileage: null, cost: 1, laborCost: 0, workerName: null, isOfficial: true, isPaid: true, status: 'approved', notes: null, isOil: false,
  createdAt: date, evidenceCount: 0, parts: names.map(name => ({ sparePartId: `p-${name}`, name, category: null, qty: 1, unitCost: 1, warehouseId: 'w1' })), ...p,
})
const run = (s: Snapshot, f: FindingOut[] = [], hidden = new Set<string>()) => buildRiskReport(buildCtx(s), f, hidden)
const finding = (ruleKey: string, vehicleId: string, p: Partial<FindingOut> = {}) => ({ ruleKey, vehicleId, detail: 'x', title: 'x', category: 'engine', severity: 'warning', subjectKey: '', fingerprint: `${ruleKey}|${vehicleId}|`, plate: null, branchId: 'b1', action: { label: '', path: '' }, ...p }) as FindingOut

test("bo'sh tashkilot: xavf ham, xato ham yo'q", () => {
  const r = run(snap())
  expect([r.risks, r.errors, r.plans]).toEqual([[], [], []])
})

describe('moy: sana yurish suratidan', () => {
  test("1500 km qoldi, kuniga 100 km — 15 kundan keyin", () => {
    const r = run(snap({ vehicles: [veh('1')], intervals: [oil('1')], dailyKm: km('1', 100) }))
    expect(r.risks).toHaveLength(1)
    expect(r.risks[0]).toMatchObject({ kind: 'service', daysLeft: 15, level: 'month', confidence: 'strong' })
  })
  test("oxirgi haftada tezlashgan bo'lsa ertaroq aytadi", () => {
    const fast = km('1', 100).map((d, i) => (i < 8 ? { ...d, km: 300 } : d))
    expect(run(snap({ vehicles: [veh('1')], intervals: [oil('1')], dailyKm: fast })).risks[0].daysLeft).toBeLessThanOrEqual(5)
  })
  test("GPS langari yo'q: shkala aralashmaydi, xizmatdan beri yurgan GPS km olinadi", () => {
    const r = run(snap({ vehicles: [veh('1')], intervals: [oil('1', { serviceOdometerKm: null, lastServiceDate: ago(50) })], dailyKm: km('1', 100) }))
    expect(r.risks[0].daysLeft).toBeGreaterThan(15) // 7000 − 5100 = 1900 km
    expect(r.risks[0].daysLeft).toBeLessThan(21)
  })
  test("sana ham, km sur'ati ham yo'q — sana o'ylab topilmaydi, lekin sikl jurnalda tirik", () => {
    const r = run(snap({ vehicles: [veh('1', { gpsUnitName: null, lastGpsSignal: null })], intervals: [oil('1', { nextDueDate: null })] }))
    expect(r.risks).toEqual([])
    expect(r.live.size).toBe(1)
  })
  test("bir intervaldan ko'p o'tgan — kiritilmagan bo'lsa kerak: xavf emas, sanoqda", () => {
    const r = run(snap({ vehicles: [veh('1', { mileage: 160000 })], intervals: [oil('1')], dailyKm: km('1', 100) }))
    expect([r.risks.length, r.stale]).toEqual([0, 1])
  })
})

describe('hujjat va xavfsizlik', () => {
  const s = (exp: Date, perDay: number) => snap({ vehicles: [veh('1', { insuranceExpiry: exp })], dailyKm: km('1', perDay) })
  test("tugagan va yurmoqda — yo'lga chiqmasin; turgan bo'lsa — shoshilinch emas", () => {
    expect(run(s(ago(3), 80)).risks[0].level).toBe('stop')
    expect(run(s(ago(3), 0)).risks[0].level).toBe('week')
  })
  test("bugun tugaydigan hali o'tmagan", () => expect(run(s(NOW, 80)).risks[0]).toMatchObject({ daysLeft: 0, level: 'week' }))
  test("ko'rikda tormoz kritik: ta'mir yozilsa yo'qoladi", () => {
    const base = { vehicles: [veh('1')], dailyKm: km('1', 80), inspections: [{ vehicleId: '1', date: ago(5), overall: 'critical', brakes: 'critical' }] }
    expect(run(snap(base)).risks[0]).toMatchObject({ kind: 'safety', level: 'stop' })
    expect(run(snap({ ...base, maintenance: [maint('m', '1', ago(2), ['Moy filtri'])] })).risks).toHaveLength(1)
    expect(run(snap({ ...base, maintenance: [maint('m', '1', ago(2), ['Tormoz kolodka'])] })).risks).toHaveLength(0)
  })
  test("nofaol mashina hisobga olinmaydi", () => expect(run(snap({ vehicles: [veh('1', { status: 'inactive', insuranceExpiry: ago(3) })] })).risks).toEqual([]))
})

describe("qism umri — o'z tarixidan", () => {
  test("kam ma'lumot yoki tarqoq umr — prognoz yo'q", () => {
    expect(lifespan([100, 110, 90, 100], [])).toBeNull()
    expect(lifespan([10, 20, 300, 700, 900, 15], [])).toBeNull()
  })
  test("ishlab turgan qismlar umrni uzaytiradi, yarmi almashmagan bo'lsa — noma'lum", () => {
    expect(lifespan([100, 100, 105, 95, 110], [])!.median).toBe(100)
    expect(lifespan([100, 100, 105, 95, 110], [150, 150, 160, 170, 180, 190])).toBeNull()
  })
  test('muddati yaqinlashgan mashina chiqadi, yangi almashtirilgani chiqmaydi', () => {
    const vs = ['1', '2', '3', '4'].map(i => veh(i))
    const ms = vs.flatMap((v, i) => [500, 400, 300].map(d => maint(`${v.id}-${d}`, v.id, ago(d - (i === 0 ? 200 : 290)), ['Tormoz kolodka'])))
    const r = run(snap({ vehicles: vs, maintenance: ms, dailyKm: vs.flatMap(v => km(v.id, 50)), inventory: [{ partId: 'p-Tormoz kolodka', partName: 'Kolodka', warehouseId: 'w1', warehouseName: 'Asosiy', qty: 0, reorderLevel: 1, unitPrice: 1, lastRestockDate: null, lastArrival: null, lastOutgoing: null }] }))
    const w = r.risks.filter(x => x.kind === 'wear')
    expect(w.map(x => x.vehicleId)).toEqual(['1'])
    expect(w[0]).toMatchObject({ confidence: 'guess', stock: { ok: false } })
  })
})

describe('dvigatel: mustaqil belgilar', () => {
  const s = snap({ vehicles: [veh('1')] })
  test("bitta belgi yoki bitta oiladagi ikki belgi yetmaydi", () => {
    expect(run(s, [finding('service.oil_overdue_km', '1'), finding('service.oil_overdue_days', '1')]).risks).toEqual([])
  })
  test("ikki oila — taxmin, uchtasi — kuchli belgi; yanglishgan qoida sanalmaydi", () => {
    const two = [finding('service.oil_overdue_km', '1'), finding('engine.oil_topups', '1')]
    expect(run(s, two).risks[0]).toMatchObject({ kind: 'engine', level: 'month', confidence: 'guess' })
    const fuel = finding('fuel.above_model_median', '1', { mergedFrom: ['fuel.above_model_median', 'fuel.over_norm'] })
    expect(run(s, [...two, fuel]).risks[0]).toMatchObject({ level: 'week', confidence: 'strong' })
    expect(run(s, [two[0], { ...two[1], lowAccuracy: true }]).risks).toEqual([])
  })
})

test("ombor: sarf sur'atidan tugash kuni; kam ishlatilsa prognoz yo'q", () => {
  const inv = { partId: 'p-Filtr', partName: 'Filtr', warehouseId: 'w1', warehouseName: 'Asosiy', qty: 1, reorderLevel: 0, unitPrice: 1, lastRestockDate: null, lastArrival: ago(100), lastOutgoing: null }
  const ms = [10, 20, 30, 40, 50, 60, 70, 80, 85].map(d => maint(`m${d}`, '1', ago(d), ['Filtr']))
  expect(run(snap({ inventory: [inv], maintenance: ms })).org[0]).toMatchObject({ kind: 'stock', daysLeft: 10 })
  expect(run(snap({ inventory: [inv], maintenance: ms.slice(0, 2) })).org).toEqual([])
})

test("reja: bir kirishga birlashtiradi, yaqin ishni ham qo'shadi", () => {
  const r = run(snap({
    vehicles: [veh('1')], dailyKm: km('1', 100),
    intervals: [oil('1'), oil('1', { serviceType: 'air_filter', nextDueKm: 108000 }), oil('1', { serviceType: 'fuel_filter', nextDueKm: 109500 })],
  }))
  expect(r.plans).toHaveLength(1)
  expect(r.plans[0].visit).toMatchObject({ jobs: ['Motor moyi', 'Havo filtri'], alsoSoon: ["Yoqilg'i filtri"] })
})

test("yashirish: xavfning o'zi yoki unga mos savol orqali", () => {
  const s = snap({ vehicles: [veh('1', { insuranceExpiry: ago(3) })], dailyKm: km('1', 80) })
  const key = run(s).risks[0].key
  for (const h of [riskFingerprint(key), 'documents.insurance_expired|1|', 'rule:documents.insurance_expired']) expect(run(s, [], new Set([h])).risks).toEqual([])
  expect(run(s, [], new Set([riskFingerprint(key)])).live.has(key)).toBe(true)
})

describe('natija jurnali', () => {
  const row = { kind: 'service', dueAt: ago(5), firstDueAt: ago(5), firstSeenAt: ago(30) }
  const ctx = { doneAt: ago(8), vehicleActive: true, engineEvent: false }
  test('vaqtida / kech / tasdiqlanmagan / ishdan chiqqan', () => {
    expect(decideOutcome(row, ctx)).toBe('prevented')
    expect(decideOutcome(row, { ...ctx, doneAt: ago(1) })).toBe('late')
    expect(decideOutcome(row, { ...ctx, doneAt: null })).toBe('cleared')
    expect(decideOutcome(row, { ...ctx, vehicleActive: false })).toBe('dropped')
  })
  test("aytilganda allaqachon o'tib ketgan bo'lsa — yutuq emas", () => expect(decideOutcome({ ...row, firstDueAt: ago(40) }, ctx)).toBe('late'))
  test("dvigatel: baribir buzilgan bo'lsa yashirilmaydi, belgi yo'qolsa yutuq deb sanalmaydi", () => {
    expect(decideOutcome({ ...row, kind: 'engine' }, { ...ctx, engineEvent: true })).toBe('happened')
    expect(decideOutcome({ ...row, kind: 'engine' }, ctx)).toBe('cleared')
  })
  test("interval tahrirlansa — bajarilgan hisoblanmaydi, almashtirilsa — sanasi olinadi", () => {
    const r = { key: 'service|1|oil_change|107000|', kind: 'service', vehicleId: '1', dueAt: ago(1), firstSeenAt: ago(20) }
    const c = (d: Date) => buildCtx(snap({ vehicles: [veh('1')], intervals: [oil('1', { lastServiceDate: d })] }))
    expect(renewedAt(c(ago(200)), r)).toBeNull()
    expect(renewedAt(c(ago(2)), r)).toEqual(ago(2))
  })
  test('hisob', () => expect(trackRecord([{ status: 'prevented', firstSeenAt: ago(20), closedAt: ago(10) }, { status: 'late', firstSeenAt: ago(9), closedAt: ago(1) }], 90)).toMatchObject({ prevented: 1, late: 1, avgLeadDays: 10 }))
})

test("savol-javob: oldindagi haqida so'ralsa radar javob beradi, o'tmish haqida — yo'q", () => {
  const s = snap({ vehicles: [veh('574', { insuranceExpiry: ago(3) })], dailyKm: km('574', 80) })
  const c = buildCtx(s), rep = buildRiskReport(c, [])
  expect(answerRisk("Qaysi mashinalar yo'lga chiqmasligi kerak?", c, rep)!.table!.rows).toHaveLength(1)
  expect(answerRisk('30 574 OBA da nima kutilyapti?', c, rep)!.table!.rows).toHaveLength(1)
  expect(answerRisk("30 574 OBA moyi qachon almashtirilgan?", c, rep)).toBeNull()
})
