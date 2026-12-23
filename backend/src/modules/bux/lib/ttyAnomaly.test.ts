import { cleanText, latinPlate, textIssues, analyzeTrips, preflightRisks, activeLessons, weightTons, splitQty, TripFeat } from './ttyAnomaly'
import { buildDidoxRows, colIndex, didoxWarnings } from './didoxRows'
import { EttnAllocation } from './ettnRows'

const f = (p: Partial<TripFeat> & { id: string }): TripFeat => ({
  date: '2026-12-16', state: 'sent', vehicleId: 'v1', plate: '30 111 AAA', carrierTin: '300000001', driverPinfl: '11111111111111',
  buyerTin: '200000001', district: '1726:13', products: [{ mxik: '02523002001236004', name: 'Sement', unitCode: '1629438' }], ...p,
})

describe('matn tozalash', () => {
  it('ko\'rinmas belgi, ikki probel, chet probellar', () => {
    expect(cleanText('  Howo  A7​  ')).toBe('Howo A7')
    expect(cleanText(null)).toBe('')
  })
  it('davlat raqamidagi kirill harflari lotinga', () => {
    expect(latinPlate('30 А 123 ВС')).toBe('30 A 123 BC')
  })
  it('yashirin farqlar ro\'yxati', () => {
    expect(textIssues('Howo  A7 ')).toEqual(['ikki probel', 'chetida probel'])
    expect(textIssues('30 А 123 BC', true)).toEqual(['kirill harfi'])
    expect(textIssues('Портландцемeнт')).toEqual(["bitta so'zda lotin va kirill aralash"])
    expect(textIssues('Shacman X3000')).toEqual([])
  })
})

describe('farq tahlili', () => {
  const sent = Array.from({ length: 6 }, (_, i) => f({ id: `s${i}`, vehicleId: `g${i}`, plate: `30 10${i} AAA`, driverPinfl: `2222222222222${i}` }))
  it('hech o\'tmagan mashina, 14 xonali tashuvchi, bir kunda ikki mashinada haydovchi', () => {
    const bad1 = f({ id: 'b1', state: 'problem', vehicleId: 'x1', plate: '30 999 AAA', carrierTin: '12345678901234', driverPinfl: '22222222222220' })
    const r = analyzeTrips([...sent, bad1])
    const codes = r.hints.b1.map(h => h.code)
    expect(codes).toEqual(expect.arrayContaining(['vehicle_never', 'carrier_pinfl', 'driver_same_day']))
    expect(r.hints.b1[0].code).toBe('vehicle_never') // eng og'iri birinchi
    expect(r.patterns[0].count).toBe(1)
  })
  it('o\'tganlar kam bo\'lsa statistika xulosasi chiqmaydi (yangi mashina — xato emas)', () => {
    const r = analyzeTrips([f({ id: 's' }), f({ id: 'b', state: 'problem', vehicleId: 'new' })])
    expect(r.hints.b).toEqual([])
  })
  it('umumiy xulosa: bir xil farq bir nechta TTY\'da', () => {
    const bads = ['x1', 'x2', 'x3'].map((v, i) => f({ id: `b${i}`, state: 'problem', vehicleId: v, plate: `01 97${i} AAA` }))
    const r = analyzeTrips([...sent, ...bads])
    const p = r.patterns.find(x => x.code === 'vehicle_never')!
    expect(p.count).toBe(3)
    expect(p.keys).toHaveLength(3)
  })
  it('matndagi yashirin farq — avtomatik tozalanadi deb aytiladi', () => {
    const r = analyzeTrips([...sent, f({ id: 'b', state: 'problem', vehicleId: 'g0', driverPinfl: '22222222222220', date: '2026-12-15', texts: [{ label: 'Mashina modeli', value: 'Howo  A7' }] })])
    expect(r.hints.b.map(h => h.code)).toEqual(['text'])
  })
})

describe("o'z-o'zini sozlash (Didox xatosidan o'rganish)", () => {
  const sent = Array.from({ length: 6 }, (_, i) => f({ id: `s${i}`, vehicleId: `g${i}`, checkedAt: '2026-12-10T00:00:00Z' }))
  const err = f({ id: 'e', state: 'problem', vehicleId: 'x', plate: '30 837 AAA', didoxError: 'Транспорт не найден', didoxErrorAt: '2026-12-16T00:00:00Z' })
  it('xato o\'rganiladi va keyingi faylda ogohlantiriladi', () => {
    const risks = preflightRisks([...sent, err], [f({ id: 'n', state: 'other', vehicleId: 'x', plate: '30 837 AAA' })])
    expect(risks.some(r => r.includes('Транспорт не найден'))).toBe(true)
    expect(risks.some(r => r.includes("birortasi ham o'tmagan"))).toBe(true)
  })
  it('mashina keyin o\'tgach — ogohlantirish o\'zi yo\'qoladi', () => {
    const fixed = f({ id: 'ok', vehicleId: 'x', checkedAt: '2026-12-17T00:00:00Z' })
    expect(activeLessons([...sent, err, fixed])).toEqual([])
    expect(preflightRisks([...sent, err, fixed], [f({ id: 'n', state: 'other', vehicleId: 'x' })])).toEqual([])
  })
  it('tarixsiz yangi mashina — xavf emas', () => {
    expect(preflightRisks(sent, [f({ id: 'n', state: 'other', vehicleId: 'brand-new' })])).toEqual([])
  })
})

describe("ko'p tovarli TTY", () => {
  it('yaxlitlash qoldig\'i oxirgi tovarga — yig\'indi aniq teng', () => {
    const q = splitQty(10, [1, 1, 1])
    expect(q).toEqual([3.333, 3.333, 3.334])
    expect(q.reduce((s, x) => s + x, 0)).toBeCloseTo(10, 6)
  })
  it('og\'irlik o\'lchov birligidan', () => {
    expect(weightTons('тонна', 5)).toBe(5)
    expect(weightTons('', 5)).toBe(5)
    expect(weightTons('кг', 1500)).toBe(1.5)
    expect(weightTons('дона', 10)).toBeNull()
  })

  const alloc = (items: any[], quantity: number, invQty: number): EttnAllocation => ({
    invoice: { id: 'i1', invoiceNumber: '15', invoiceDate: '2026-12-16', buyerTin: '200000001', quantity: invQty, items } as any,
    vehicle: { plateNumber: '30 А 123 ВС', vehicleModel: 'Howo  A7 ', ownerType: 'own', driverPinfl: '11111111111111' } as any,
    quantity, packaging: 'any', address: { oblastCode: '1726', rayonCode: '13', street: 'Navoiy', house: '5' } as any, ttnDate: '2026-12-16',
  })
  it('Excel: har tovar alohida qator, miqdor yig\'indisi teng, matn tozalangan, kg og\'irligi tonnada', () => {
    const a = alloc([
      { productName: 'Sement  M400', productMxik: '02523002001236004', unitName: 'тонна', quantity: 1, price: 1 },
      { productName: 'Sement M500', productMxik: '02523002001236004', unitName: 'тонна', quantity: 1, price: 1 },
      { productName: 'Gips', productMxik: '02523002001236004', unitName: 'кг', quantity: 1, price: 1 },
    ], 10, 3)
    const { rows } = buildDidoxRows([a], { companyTin: '300000001', loadingOblast: '1726', loadingRayon: '13' })
    expect(rows).toHaveLength(3)
    const bc = rows.map(r => Number(r[colIndex('BC')]))
    expect(bc.reduce((s, x) => s + x, 0)).toBeCloseTo(10, 6)
    expect(rows[0][colIndex('X')]).toBe('30 A 123 BC')
    expect(rows[0][colIndex('Y')]).toBe('Howo A7')
    expect(rows[0][colIndex('BA')]).toBe('Sement M400')
    expect(rows[2][colIndex('BF')]).toBeCloseTo(Number(rows[2][colIndex('BC')]) / 1000, 6)
    // TTN maydonlari faqat birinchi qatorda — aks holda Didox har tovarni alohida TTN qiladi
    expect(rows[0][colIndex('A')]).toBe(1)
    expect(rows[0][colIndex('C')]).toBe('15-1')
    for (const r of rows.slice(1)) {
      const filled = r.map((v, i) => (v === '' ? -1 : i)).filter(i => i >= 0)
      expect(filled.every(i => i >= colIndex('AX') && i <= colIndex('BG'))).toBe(true)
    }
    expect(rows.map(r => r[colIndex('AX')])).toEqual([1, 2, 3])
  })
  it('ogohlantirish: aralash o\'lchov birligi va bo\'lingan faktura', () => {
    const a = alloc([
      { productName: 'Sement', unitName: 'тонна', quantity: 20 },
      { productName: 'Qop', unitName: 'дона', quantity: 100 },
    ], 10, 120)
    const w = didoxWarnings([a])
    expect(w.some(x => x.includes("har xil o'lchov"))).toBe(true)
    expect(w.some(x => x.includes('дона'))).toBe(true)
  })
})
