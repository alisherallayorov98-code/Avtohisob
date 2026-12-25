import { duplicateReason, twinInvoices, voidCover, DupTrip } from './ttyDuplicate'
import { coverageOf } from './tripItems'
import { classifyInvoices } from './invoiceDedupe'

const t = (o: Partial<DupTrip> = {}): DupTrip => ({ ttnNumber: '5-1', createdAt: '2026-12-20T05:00:00Z', ...o })
const looked = '2026-12-21T05:00:00Z'

describe('duplicateReason — qayta yozilsa ikki marta ketishi mumkinmi', () => {
  it('kutilayotgan, topilmagan, qoralama, yuborilgan — tasdiq kerak', () => {
    for (const x of [t(), t({ didoxLookedAt: looked }), t({ didoxStatus: 'draft' }), t({ didoxStatus: 'sent' })]) expect(duplicateReason(x, [])).toBeTruthy()
  })
  it('Didox rad etgan yoki xato qaytargan — xavfsiz', () => {
    expect(duplicateReason(t({ didoxStatus: 'rejected' }), ['5-1'])).toBeNull()
    expect(duplicateReason(t({ didoxLookedAt: looked, didoxErrorAt: looked }), [])).toBeNull()
  })
  it('xato oldingi urinishniki — keyin qayta yuborilgan, yana tasdiq kerak', () => {
    expect(duplicateReason(t({ didoxErrorAt: looked, retriedAt: '2026-12-22T05:00:00Z', didoxLookedAt: '2026-12-23T05:00:00Z' }), [])).toBeTruthy()
  })
  it('arxivda raqami ko\'ringan', () => expect(duplicateReason(t({ didoxLookedAt: looked }), ['№5-1'])).toContain('arxivida'))
})

describe('Didox\'da bor TTY hisobga olinadi', () => {
  const trips = [{ quantity: 15, ttnNumber: '5-1' }, { quantity: 15, ttnNumber: '5-2' }]
  it('reys belgisi "kutilmoqda" bo\'lsa ham to\'liq — qayta yozilmaydi', () => {
    expect(coverageOf({ quantity: 30, ttyStatus: 'full', ttyQty: 30, ttyNumbers: ['5-1', '5-2'] }, trips)).toMatchObject({ target: 0, topUp: true, didoxOnly: 0 })
  })
  it('bittasi Didox\'da — mavjudlari saqlanadi, faqat qolgani yoziladi', () => {
    expect(coverageOf({ quantity: 40, ttyStatus: 'partial', ttyQty: 15, ttyNumbers: ['5-1'] }, trips)).toMatchObject({ target: 10, topUp: true, kept: 30 })
  })
  it('rad etilgan reys raqami arxivda bo\'lsa ham qayta yoziladi', () => {
    expect(coverageOf({ quantity: 15, ttyStatus: 'full', ttyQty: 15, ttyNumbers: ['5-1'] }, [{ quantity: 15, ttnNumber: '5-1', didoxStatus: 'rejected' }])).toMatchObject({ target: 15, topUp: false })
  })
})

describe('voidCover — Didox\'da bekor qilingan TTY', () => {
  it('hammasi bekor — faktura to\'liq ochiladi, raqam eslab qolinadi', () => {
    const c = voidCover({ quantity: 30, ttyNumbers: ['5-1', '5-2'] }, ['5-1', '5-2'], 0)
    expect(c).toEqual({ ttyStatus: 'none', ttyQty: 0, ttyNumbers: [], ttyVoidNumbers: ['5-1', '5-2'] })
    expect(coverageOf({ quantity: 30, ...c }, []).target).toBe(30)
  })
  it('bir qismi bekor — faqat o\'sha qismi ochiladi', () => {
    const c = voidCover({ quantity: 30, ttyNumbers: ['5-1', '5-2'], ttyVoidNumbers: ['5-9'] }, ['5-1'], 12)
    expect(c).toEqual({ ttyStatus: 'partial', ttyQty: 12, ttyNumbers: ['5-2'], ttyVoidNumbers: ['5-9', '5-1'] })
    expect(coverageOf({ quantity: 30, ...c }, []).target).toBe(18)
  })
})

describe('ikki nusxada saqlangan faktura', () => {
  const a = { id: 'a', invoiceNumber: '5', invoiceDate: '2026-12-20', buyerTin: '1' }
  it('nusxaga TTY yozilgan yoki ikkalasi tanlangan — ogohlantiriladi', () => {
    expect(twinInvoices([a], [a, { ...a, id: 'b', written: true }])).toHaveLength(1)
    expect(twinInvoices([a, { ...a, id: 'b' }], [a, { ...a, id: 'b' }])).toHaveLength(2)
    expect(twinInvoices([a], [a, { ...a, id: 'b' }, { ...a, id: 'c', invoiceDate: '2025-12-20', written: true }])).toHaveLength(0)
  })
  it('bir yuklashda biri Roaming ID bilan, biri ID\'siz — bitta; ID\'lari har xil — ikkita hujjat', () => {
    const x = { buyerTin: '1', invoiceNumber: '5', invoiceDate: '2026-12-20' }
    const st = (l: any[]) => classifyInvoices(l, []).map(r => r.status)
    expect(st([{ ...x, roamingId: 'aa' }, x])).toEqual(['new', 'batch'])
    expect(st([x, { ...x, roamingId: 'aa' }])).toEqual(['new', 'batch'])
    expect(st([{ ...x, roamingId: 'aa' }, { ...x, roamingId: 'bb' }])).toEqual(['new', 'new'])
  })
})
