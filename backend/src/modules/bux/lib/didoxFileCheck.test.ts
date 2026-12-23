import { buildDidoxRows, colIndex, DIDOX_HEADER } from './didoxRows'
import { checkDidoxRows, groupByTty, reportMessage } from './didoxFileCheck'

const settings = { companyTin: '300000001', loadingOblast: '1718', loadingRayon: '2', loadingAddress: 'Ингичка, 2' }
const alloc = (o: any = {}, items?: any[]): any => ({
  invoice: { id: 'i1', invoiceNumber: '3340', invoiceDate: '2026-12-21', contractNumber: '7', contractDate: '2026-02-21', buyerTin: '305123456', quantity: 30,
    items: items || [{ productName: 'Sement', productMxik: '02523002001236004', unitName: 'tonna', quantity: 30, price: 412202.380952381 }] },
  vehicle: { plateNumber: '30253LBA', vehicleModel: 'HOWO', ownerType: 'own', driverPinfl: '31708931590013' },
  quantity: 30, packaging: 'any', address: { oblastCode: '1726', rayonCode: '13', street: 'Navoiy', house: '5' }, ttnDate: '2026-12-21', ...o,
})
const build = (l: any[]) => buildDidoxRows(l, settings).rows

describe('Didox fayli yakuniy tekshiruvi', () => {
  it("to'g'ri fayl — xatosiz; narx 5 xonagacha yaxlitlanadi, summa mos", () => {
    const rows = build([alloc()])
    expect(rows[0][colIndex('BD')]).toBe(412202.38095)
    expect(checkDidoxRows(rows)).toEqual([])
  })
  it("ko'p tovarli TTY ham o'tadi", () => {
    const it = (n: string) => ({ productName: n, productMxik: '02523002001236004', unitName: 'tonna', quantity: 1, price: 100.123456 })
    expect(checkDidoxRows(build([alloc({}, [it('A'), it('B'), it('C')])]))).toEqual([])
  })
  it("buzilgan maydonlar aniq aytiladi", () => {
    const rows = build([alloc()])
    const set = (c: string, v: any) => { const r = rows.map(x => [...x]); r[0][colIndex(c)] = v; return checkDidoxRows(r).join('|') }
    expect(set('F', '31.02.2026')).toContain('shartnoma sanasi')
    expect(set('AE', 123)).toContain('haydovchi')
    expect(set('BD', 'x')).toContain('narxi')
    expect(set('BE', 5)).toContain('teng emas')
    expect(set('Y', '')).toContain('modeli')
    expect(checkDidoxRows([...rows, ...rows]).join()).toContain('ikki marta')
  })
  it("eski xato tuzilish (TTY maydoni tovar qatorida) ushlanadi", () => {
    const it = (n: string) => ({ productName: n, productMxik: '02523002001236004', unitName: 'tonna', quantity: 1, price: 100 })
    const rows = build([alloc({}, [it('A'), it('B')])]); rows[1][colIndex('C')] = '3340-1'
    expect(checkDidoxRows(rows).join()).toContain('takrorlangan')
  })
})

describe('Didox xato fayli', () => {
  const W = DIDOX_HEADER[0].length
  const ours = build([alloc()])
  it("qo'shimcha ustun, raqamli ustun va izohdagi xabar olinadi; o'zimizniki va erkin matn — yo'q", () => {
    const text = ours[0].map(v => (v === '' ? null : String(v)))
    const g = groupByTty([{ cells: text, notes: [] }], r => r.cells)
    expect([...g.keys()]).toEqual(['3340-1'])
    expect(reportMessage([{ cells: text, notes: [] }], ours, W)).toBe('')
    expect(reportMessage([{ cells: [...text, 'Водитель не найден'], notes: [] }], ours, W)).toBe('Водитель не найден')
    const c = [...text]; c[colIndex('AE')] = 'ПИНФЛ не найден'; c[colIndex('BA')] = "Boshqa tovar nomi"
    expect(reportMessage([{ cells: c, notes: ['Ошибка даты'] }], ours, W)).toBe('ПИНФЛ не найден; Ошибка даты')
  })
})
