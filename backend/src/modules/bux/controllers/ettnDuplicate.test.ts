// Butun yo'l: fayl yaratish / qayta yuborish / bekor belgilash — bitta TTY Didox'ga ikki marta ketmasin (xotiradagi baza)
const db: Record<string, any[]> = {}
const hit = (r: any, w: any = {}): boolean => Object.entries(w).every(([k, v]: any) => {
  if (k === 'OR') return v.some((x: any) => hit(r, x))
  if (k === 'AND') return v.every((x: any) => hit(r, x))
  const c = r[k] ?? null
  if (v === null || typeof v !== 'object' || v instanceof Date) return c === v
  if ('in' in v) return v.in.includes(c)
  if ('notIn' in v) return !v.notIn.includes(c)
  if ('not' in v) return c !== v.not
  return true
})
const patch = (r: any, d: any) => { for (const [k, v] of Object.entries<any>(d)) r[k] = v && typeof v === 'object' && 'increment' in v ? (r[k] || 0) + v.increment : v }
let seq = 0
const model = (n: string) => ({
  findMany: async ({ where }: any = {}) => db[n].filter(r => hit(r, where)).map(r => ({ ...r })),
  findFirst: async ({ where }: any) => db[n].filter(r => hit(r, where)).map(r => ({ ...r }))[0] || null,
  groupBy: async () => [],
  create: async ({ data }: any) => { const r = { id: `${n}${++seq}`, ...data }; db[n].push(r); return r },
  createMany: async ({ data }: any) => { for (const d of data) db[n].push({ id: `${n}${++seq}`, attempts: 1, didoxStatus: null, createdAt: new Date(), ...d }) },
  update: async ({ where, data }: any) => patch(db[n].find(r => r.id === where.id), data),
  updateMany: async ({ where, data }: any) => { const l = db[n].filter(r => hit(r, where)); l.forEach(r => patch(r, data)); return { count: l.length } },
  deleteMany: async ({ where }: any) => { db[n] = db[n].filter(r => !hit(r, where)) },
})
jest.mock('../../../lib/prisma', () => { const p: any = {}; for (const n of ['buxInvoice', 'buxTrip', 'buxVehicle', 'buxEttnBatch', 'buxAuditLog', 'buxCustomer']) p[n] = model(n); p.$executeRaw = async () => 0; p.$transaction = async (f: any) => f(p); return { prisma: p, default: p } })
jest.mock('./settings', () => ({ loadSettings: async () => ({ companyTin: '300000001', loadingOblast: '1726', loadingRayon: '13', loadingAddress: "Bog' ko'chasi, 5-uy", loadingResponsiblePinfl: '30101800000001', deliveryCostPerKm: 100, ttnBackdateDays: 5 }), ensureUnitCodes: async () => ({ '02523002001236004': '1' }) }))
jest.mock('./companies', () => ({ groupIds: async () => ['o'] }))
jest.mock('./customers', () => ({ upsertCustomer: async () => null, cleanAddresses: () => [], presentAddresses: () => [] }))
jest.mock('./ttyAnalysis', () => ({ preflightFor: async () => [] }))
import { generateEttn } from './ettn'
import { retryTty, cancelTty } from './ttyControl'
import { voidDidoxTty } from './ttyVoid'
import { uzToday } from '../lib/buxCommon'

const day = uzToday()
const call = async (fn: any, body: any, params = {}) => {
  const out: any = { status: 200 }
  const res: any = { status: (s: number) => { out.status = s; return res }, json: (b: any) => { out.body = b }, send: (b: any) => { out.file = b }, setHeader: () => {} }
  await fn({ buxUser: { orgId: 'o', homeOrgId: 'o', id: 'u', name: 'U' }, body, params, query: {} }, res, (e: any) => { throw e })
  return out
}
const gen = (confirmed: string[] = [], id = 'i1') => call(generateEttn, { confirmed, allocations: [{ invoiceId: id, vehicleId: 'v', quantity: 20, packaging: 'any', address: { oblastCode: '1726', rayonCode: '13', street: "Navoiy ko'chasi", house: '1' } }] })
const codes = (r: any) => (r.body?.sections || []).map((s: any) => s.code)
const inv = (o: any = {}) => ({ id: 'i1', orgId: 'o', invoiceNumber: '5', invoiceDate: day, buyerTin: '305123456', buyerName: 'X', contractNumber: '1', contractDate: day, quantity: 20, packaging: null, written: false, didoxDocStatus: 'signed', didoxDocStatusAt: new Date(), items: [{ productName: 'Sement', productMxik: '02523002001236004', unitName: 'тонна', quantity: 20, price: 100 }], ...o })
beforeEach(() => {
  for (const n of ['buxTrip', 'buxEttnBatch', 'buxAuditLog', 'buxCustomer']) db[n] = []
  db.buxInvoice = [inv()]
  db.buxVehicle = [{ id: 'v', orgId: 'o', plateNumber: '01A111AA', vehicleModel: 'MAN', driverPinfl: '30101800000002', ownerType: 'own', maxCapacity: 25, maxDailyTrips: 5 }]
})

describe('TTY ikki marta ketmaydi', () => {
  it('toza faktura — hech qanday oynasiz fayl; ikkinchi marta — qizil tasdiq', async () => {
    const a = await gen()
    expect(a.body?.errors || a.body?.sections || []).toEqual([]); expect(a.file).toBeTruthy()
    const b = await gen()
    expect([b.status, codes(b)]).toEqual([409, ['DUPLICATE']])
    expect(b.body.sections[0].danger).toBe(true)
    expect((await gen(['DUPLICATE'])).file).toBeTruthy()
    expect(db.buxTrip).toHaveLength(1)
  })
  it("Didox'da borligi arxivdan ma'lum — tasdiq bilan ham yozilmaydi", async () => {
    await gen()
    Object.assign(db.buxInvoice[0], { ttyStatus: 'full', ttyQty: 20, ttyNumbers: ['5-1'] })
    const r = await gen(['DUPLICATE'])
    expect(r.status).toBe(409); expect(r.file).toBeUndefined()
    expect(r.body.error).toContain("to'liq yozilgan")
  })
  it('holati tekshirilmagan faktura — ogohlantirish, bekor qilingani — to\'xtaydi', async () => {
    Object.assign(db.buxInvoice[0], { didoxDocStatus: null, didoxDocStatusAt: null })
    expect(codes(await gen())).toEqual(['STATUS'])
    expect((await gen(['STATUS'])).file).toBeTruthy()
    db.buxTrip = []; Object.assign(db.buxInvoice[0], { didoxDocStatus: 'cancelled', written: false })
    expect((await gen(['STATUS'])).status).toBe(422)
  })
  it('ikkinchi nusxasiga TTY yozilgan faktura', async () => {
    db.buxInvoice.push(inv({ id: 'i2', written: true }))
    expect(codes(await gen())).toEqual(['DUPLICATE'])
  })
  it("ro'yxatda topilmagan TTY tasdiqsiz qayta yuborilmaydi; Didox xato qaytargani — tasdiqsiz", async () => {
    await gen()
    const t = db.buxTrip[0]; t.didoxLookedAt = new Date()
    const dry = await call(retryTty, { ids: [t.id], dryRun: true })
    expect(dry.body.data).toMatchObject({ ready: [], needCheck: 1 })
    expect((await call(retryTty, { ids: [t.id] })).status).toBe(422)
    t.didoxErrorAt = new Date(Date.now() + 1000)
    expect((await call(retryTty, { ids: [t.id] })).file).toBeTruthy()
  })
  it("Didox'da rad etilgan TTY bekor qilinsa — faktura ochiladi, eski raqam qayta berilmaydi", async () => {
    await gen()
    Object.assign(db.buxTrip[0], { didoxStatus: 'rejected' })
    Object.assign(db.buxInvoice[0], { ttyStatus: 'full', ttyQty: 20, ttyNumbers: ['5-1'] })
    await call(cancelTty, { ids: [db.buxTrip[0].id], confirm: true })
    expect(db.buxInvoice[0]).toMatchObject({ ttyStatus: 'none', ttyNumbers: [], ttyVoidNumbers: ['5-1'], written: false })
    expect((await gen()).file).toBeTruthy()
    expect(db.buxTrip[0].ttnNumber).toBe('5-2')
  })
  it("Didox'ning o'zida bekor qilingan TTY belgilansa — yozish mumkin", async () => {
    Object.assign(db.buxInvoice[0], { ttyStatus: 'full', ttyQty: 20, ttyNumbers: ['77'], written: true })
    expect((await gen()).status).toBe(409)
    expect((await call(voidDidoxTty, { numbers: ['77'], note: '' }, { id: 'i1' })).status).toBe(400)
    expect((await call(voidDidoxTty, { numbers: ['77'], note: 'mijoz qaytardi' }, { id: 'i1' })).status).toBe(200)
    expect(db.buxAuditLog).toHaveLength(1)
    expect((await gen()).file).toBeTruthy()
  })
})
