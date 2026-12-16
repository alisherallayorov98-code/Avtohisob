import { reconcileDidox, normNo, normDate, statusKind, looksLikeImportTemplate, ReconError, Cell, waybillRow, WAYBILL_HEADER, mergeRecon } from './didoxReconcile'
import { DIDOX_HEADER } from './didoxRows'

const COMPANY = '300000001'
const trips = [
  { id: 't1', ttnNumber: '15-1', date: '2026-12-10', buyerTin: '305123456' },
  { id: 't2', ttnNumber: '15-2', date: '2026-12-10', buyerTin: '305123456', itemRows: 2 },
  { id: 't3', ttnNumber: '16-1', date: '2026-12-11', buyerTin: '306000001' },
  { id: 't4', ttnNumber: '17-1', date: '2026-12-11', buyerTin: '307000002' },
]
// Didox ro'yxatiga o'xshash: sarlavha, keyin qatorlar (ustun tartibi bizniki emas)
const head: Cell[] = ['№', 'Статус', 'Номер ТТН', 'Дата ТТН', 'ИНН отправителя', 'Получатель', 'ИНН получателя']
const row = (no: string, date: Cell, sender: string, buyer: string, status = 'Подписан'): Cell[] => ['1', status, no, date, sender, 'X MCHJ', buyer]

describe('Didox solishtirish', () => {
  it('normallashtirish', () => {
    expect(normNo(' № 15 - 1 ')).toBe('15-1')
    expect(normNo('d-14-1')).toBe('D-14-1')
    expect(normDate('10.12.2026 14:05')).toBe('2026-12-10')
    expect(normDate(new Date(Date.UTC(2026, 11, 10)))).toBe('2026-12-10')
    expect(normDate(46366)).toBe('2026-12-10')
    expect(statusKind('Отклонен')).toBe('rejected')
    expect(statusKind('Черновик')).toBe('draft')
    expect(statusKind('Imzolangan')).toBe('sent')
  })

  it("yuborilgan / o'tmay qolgan / begona / shubhali — aniq ajratiladi", () => {
    const rows: Cell[][] = [
      ['Реестр ТТН'], head,
      row('15-1', '10.12.2026', COMPANY, '305123456'),
      row('15-2', new Date(Date.UTC(2026, 11, 10)), COMPANY, '305123456'),
      row('16-1', '11.12.2026', COMPANY, '306000001', 'Черновик'),
      row('15-1', '03.02.2025', COMPANY, '309999999'), // eski yilning xuddi shu raqamli TTY'si
      row('99-1', '10.12.2026', COMPANY, '305123456'), // Didox'ning o'zida yaratilgan
      row('17-1', '11.12.2026', '311111111', '307000002'), // boshqa korxona
    ]
    const r = reconcileDidox(rows, trips, COMPANY)
    expect(r.columns).toMatchObject({ number: 2, date: 3, sender: 4, buyer: 6, status: 1, headerRow: 1 })
    expect(r.trips).toEqual({ t1: 'sent', t2: 'sent', t3: 'draft', t4: 'missing' })
    expect(r.rows.filter(x => x.kind === 'foreign').map(x => x.number)).toEqual(['99-1', '17-1'])
    const sus = r.rows.find(x => x.kind === 'suspect')!
    expect(sus.number).toBe('15-1')
    expect(sus.reason).toMatch(/03\.02\.2025/)
    expect(r.duplicates).toEqual([])
  })

  it("yuborilgan + o'tmay qolgan = jami (hech bir reys yo'qolmaydi)", () => {
    const rows: Cell[][] = [head, row('15-1', '10.12.2026', COMPANY, '305123456')]
    const r = reconcileDidox(rows, trips, COMPANY)
    const states = Object.values(r.trips)
    expect(states.length).toBe(trips.length)
    expect(states.filter(s => s === 'sent').length + states.filter(s => s !== 'sent').length).toBe(4)
    expect(states.filter(s => s === 'missing').length).toBe(3)
  })

  it("takror: bir TTY kutilganidan ko'p qatorda; ko'p tovarli TTY qatorlari takror emas", () => {
    const rows: Cell[][] = [head,
      row('15-1', '10.12.2026', COMPANY, '305123456'), row('15-1', '10.12.2026', COMPANY, '305123456'),
      row('15-2', '10.12.2026', COMPANY, '305123456'), row('15-2', '10.12.2026', COMPANY, '305123456')]
    const r = reconcileDidox(rows, trips, COMPANY)
    expect(r.duplicates).toEqual(['15-1'])
  })

  it("raqam topilmasa — xato (hammasini 'o'tmagan' deb ko'rsatmaydi)", () => {
    expect(() => reconcileDidox([head, row('1-1', '10.12.2026', COMPANY, '1')], trips, COMPANY)).toThrow(ReconError)
  })

  it("rad etilgan qator keyin yuborilgani bilan almashadi; rad etilgan — 'yuborilgan' emas", () => {
    const rows: Cell[][] = [head,
      row('15-1', '10.12.2026', COMPANY, '305123456', 'Отклонен'),
      row('16-1', '11.12.2026', COMPANY, '306000001', 'Отклонен'), row('16-1', '11.12.2026', COMPANY, '306000001', 'Подписан')]
    const r = reconcileDidox(rows, trips, COMPANY)
    expect(r.trips.t1).toBe('rejected')
    expect(r.trips.t3).toBe('sent')
  })

  it('sarlavhasiz, holat ustunisiz ro\'yxat ham ishlaydi', () => {
    const rows: Cell[][] = [['15-1', '10.12.2026', '305123456'], ['16-1', '11.12.2026', '306000001']]
    const r = reconcileDidox(rows, trips, COMPANY)
    expect(r.trips).toMatchObject({ t1: 'sent', t3: 'sent', t2: 'missing' })
  })

  it("saytning o'z import fayli taniladi", () => {
    expect(looksLikeImportTemplate(DIDOX_HEADER as Cell[][], DIDOX_HEADER as string[][])).toBe(true)
    expect(looksLikeImportTemplate([head], DIDOX_HEADER as string[][])).toBe(false)
  })

  it('Didox arxivi: TTY JSON → qator (kalit harfi farqsiz), hisob-faktura JSON — o\'tkaziladi', () => {
    const wb = (no: string, date: string, from: string, to: string) => ({ waybilldoc: { waybillno: no, waybilldate: date }, consignor: { tinorpinfl: from }, Consignee: { TinOrPinfl: to }, roadway: { truck: { regno: '01A123BC' } } })
    expect(waybillRow(wb('15-1', '2026-12-10', COMPANY, '305123456'))).toEqual(['15-1', '2026-12-10', COMPANY, '305123456', 'Yuborilgan', '01A123BC'])
    expect(waybillRow({ facturaDoc: { facturaNo: '15' } })).toBeNull()
    const rows: Cell[][] = [WAYBILL_HEADER,
      waybillRow(wb('15-1', '2026-12-10', COMPANY, '305123456'))!, waybillRow(wb('16-1', '2026-12-11', COMPANY, '306000001'))!,
      waybillRow(wb('15-2', '2025-01-01', COMPANY, '305123456'))!, // eski — shu raqam, boshqa sana
    ]
    const a = reconcileDidox(rows, trips, COMPANY)
    expect(a.trips).toEqual({ t1: 'sent', t2: 'missing', t3: 'sent', t4: 'missing' })
    expect(a.rows.find(r => r.kind === 'suspect')?.number).toBe('15-2')
    // Excel ro'yxati bilan birlashtirish: eng yuqori holat
    const b = reconcileDidox([head, row('17-1', '11.12.2026', COMPANY, '307000002', 'Черновик')], trips, COMPANY)
    expect(mergeRecon([a, b]).trips).toEqual({ t1: 'sent', t2: 'missing', t3: 'sent', t4: 'draft' })
  })
})
