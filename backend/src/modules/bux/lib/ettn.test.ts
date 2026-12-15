import { autoSplit, bulkAutoDispatch, isAvailable } from './splitter'
import { detectPackaging, packagingGroups, vehicleFits } from './cargoType'
import { classifyInvoices } from './invoiceDedupe'
import { buildReport } from './ttnReport'
import { buildEttnRows, normalizePlate, validateAllocations, oblastDistance, isoDate, EttnAllocation } from './ettnRows'
import { parseInvoiceText, parseRowValues } from './invoiceText'

const TODAY = '2026-11-11'

describe('splitter', () => {
  const fleet = [{ id: 'A', maxCapacity: 10, maxDailyTrips: 2 }]
  const inv = [{ id: 'i1', buyerTin: '1', quantity: 30 }]

  it('bugungi reyslar kunlik limitga qo\'shiladi', () => {
    const r = bulkAutoDispatch(inv, fleet, { A: 1 }, TODAY)
    expect(r.allocations).toHaveLength(1)
    expect(r.remainingInvoices[0]).toMatchObject({ remainingQty: 20, reason: 'trip_limit' })
  })
  it('ta\'mirdagi mashina ishlatilmaydi', () => {
    expect(isAvailable({ id: 'x', maxCapacity: 1, pausedUntil: '2026-11-15' }, TODAY)).toBe(false)
    expect(isAvailable({ id: 'x', maxCapacity: 1, pausedUntil: '2026-11-10' }, TODAY)).toBe(true)
    expect(bulkAutoDispatch(inv, [{ ...fleet[0], pausedUntil: '2099-01-01' }], {}, TODAY).allocations).toHaveLength(0)
  })
  it('autoSplit: 150t, 3×50t — 3 mashina 1 reysdan', () => {
    const v = ['1', '2', '3'].map(id => ({ id, maxCapacity: 50, maxDailyTrips: 2 }))
    const r = autoSplit(150, v, TODAY)
    expect(r.allocations).toHaveLength(3)
    expect(r.remaining).toBe(0)
  })
  it('mashinalar teng yuklanadi (eng kam reysli birinchi)', () => {
    const f = [{ id: 'A', maxCapacity: 10, maxDailyTrips: 5 }, { id: 'B', maxCapacity: 10, maxDailyTrips: 5 }]
    const r = bulkAutoDispatch([{ id: 'i', quantity: 40 }], f, {}, TODAY)
    expect(r.allocations.filter(a => a.vehicleId === 'A')).toHaveLength(2)
    expect(r.allocations.filter(a => a.vehicleId === 'B')).toHaveLength(2)
  })
  it('mijozning o\'z mashinasi faqat o\'z fakturasida', () => {
    const f = [{ id: 'own', maxCapacity: 20 }, { id: 'cust', maxCapacity: 20, customerTin: '777' }]
    expect(bulkAutoDispatch([{ id: 'a', buyerTin: '777', quantity: 20 }], f, {}, TODAY).allocations[0].vehicleId).toBe('cust')
    expect(bulkAutoDispatch([{ id: 'b', buyerTin: '1', quantity: 20 }], f, {}, TODAY).allocations[0].vehicleId).toBe('own')
  })
  it('sochma sement faqat sementovozda', () => {
    const f = [{ id: 'bort', maxCapacity: 20, cargoType: 'bag' }, { id: 'sv', maxCapacity: 25, cargoType: 'bulk' }]
    const r = bulkAutoDispatch([{ id: 'x', quantity: 20, items: [{ productName: 'Цемент рассыпной', quantity: 20 }] }], f, {}, TODAY)
    expect(r.allocations.map(a => a.vehicleId)).toEqual(['sv'])
  })
})

describe('cargoType', () => {
  it('nomdan qadoq turi', () => {
    expect(detectPackaging('Цемент навалом М400')).toBe('bulk')
    expect(detectPackaging('Sement qopda 50kg')).toBe('bag')
    expect(detectPackaging('Qum')).toBe('unknown')
  })
  it('qopli va sochma alohida guruh', () => {
    const g = packagingGroups({ items: [{ productName: 'sochma', quantity: 10 }, { productName: 'qop', quantity: 5 }] })
    expect(g).toEqual([{ packaging: 'bulk', quantity: 10 }, { packaging: 'bag', quantity: 5 }])
  })
  it('sementovozga qopli yuk tushmaydi', () => {
    expect(vehicleFits({ cargoType: 'bulk' }, 'bag')).toBe(false)
    expect(vehicleFits({ cargoType: 'any' }, 'bulk')).toBe(false)
  })
})

describe('invoiceDedupe', () => {
  it('roaming ID va STIR+raqam+sana bo\'yicha', () => {
    const ex = [{ id: 'e1', roamingId: 'ABC', written: true }, { id: 'e2', buyerTin: '305', invoiceNumber: '15', invoiceDate: '2026-05-19' }]
    const r = classifyInvoices([
      { roamingId: 'abc' }, { buyerTin: '305', invoiceNumber: '15', invoiceDate: '2026-05-19' }, { roamingId: 'new' }, { roamingId: 'NEW' },
    ], ex)
    expect(r.map(x => x.status)).toEqual(['written', 'pending', 'new', 'batch'])
    expect(r[1].existingId).toBe('e2')
  })
})

describe('ttnReport', () => {
  it('tur, mashina, mijoz, kun va sana oralig\'i', () => {
    const log = [
      { date: '2026-11-10', plateNumber: '01A', buyerTin: '1', buyerName: 'X', packaging: 'bulk', quantity: 30 },
      { date: '2026-11-11', plateNumber: '01A', buyerTin: '2', buyerName: 'Y', packaging: 'bag', quantity: 20 },
      { date: '2026-11-11', plateNumber: '02B', buyerTin: '2', buyerName: 'Y', packaging: 'bag', quantity: 10 },
    ]
    const all = buildReport(log)
    expect(all.totalTons).toBe(60)
    expect(all.byType.bulk.tons).toBe(30)
    expect(all.byDay).toHaveLength(2)
    const day = buildReport(log, '2026-11-11', '2026-11-11')
    expect(day.totalTrips).toBe(2)
    expect(day.byBuyer).toEqual([{ buyerTin: '2', buyerName: 'Y', trips: 2, tons: 30 }])
    expect(buildReport([{ ...log[0], lateDays: 12 }, log[1]]).lateTrips).toBe(1)
  })
})

describe('ettnRows', () => {
  const alloc = (over: Partial<EttnAllocation> = {}): EttnAllocation => ({
    invoice: {
      id: 'i1', invoiceNumber: '15', invoiceDate: '03.11.2026', contractNumber: 'D-14', contractDate: '2026-01-15', buyerTin: '305123456', quantity: 25,
      items: [
        { productName: 'Sement', productMxik: '02523001001000000', unitName: 'tonna', quantity: 20, price: 55000 },
        { productName: 'Qum', productMxik: '02505001001000000', unitName: 'tonna', quantity: 5, price: 120000 },
      ],
    },
    vehicle: { plateNumber: '01a123bc', driverPinfl: '31708931590013' },
    quantity: 25, packaging: 'any', address: { oblastCode: '1727', rayonCode: '10', addressText: 'Test 1' },
    ...over,
  })
  const settings = { loadingOblast: '1726', loadingRayon: '13', loadingAddress: 'Manzil' }

  it('sarlavha + izoh, ko\'p tovarli TTN — sarlavha maydonlari faqat 1-qatorda', () => {
    const r = buildEttnRows([alloc()], settings)
    expect(r.header).toHaveLength(26)
    expect(r.rows).toHaveLength(2)
    expect(r.rows[0][1]).toBe('15-1')
    expect(r.rows[0][2]).toBe('2026-11-03')
    expect(buildEttnRows([alloc({ ttnDate: '2026-11-08' })], settings).rows[0][2]).toBe('2026-11-08')
    expect(r.rows[0][8]).toBe('01 A 123 BC')
    expect(r.rows[0][6]).toBe('305123456')
    expect(r.rows[1][0]).toBe('')
    expect(r.rows[1][19]).toBe('Qum')
    expect(r.rows[0][24]).toBe(20000)
    expect(r.rows[1][25]).toBe(5000)
    expect(r.rows[0][17]).toBe(40) // Toshkent sh → Toshkent v
    expect(r.textCols).toEqual([6, 7])
  })
  it('manzil ustunlari — "Ko\'cha, uy" aniq bitta vergul bilan (ELEX ikkiga bo\'ladi)', () => {
    const r = buildEttnRows([alloc({ address: { oblastCode: '1727', rayonCode: '10', addressText: 'Toshkent viloyati, Chirchiq shahri, Navoiy, ko`chasi 12' } })], { ...settings, loadingAddress: 'Ингичка, 2-уй' })
    expect(r.rows[0][13]).toBe('Ингичка, 2')
    expect(r.rows[0][16]).toBe('Navoiy ko`chasi, 12')
    const r2 = buildEttnRows([alloc({ address: { oblastCode: '1727', rayonCode: '10', addressText: 'x', street: 'Rustaveli, ko`chasi', house: '7' } })], settings)
    expect(r2.rows[0][16]).toBe('Rustaveli ko`chasi, 7')
  })
  it('bir faktura ikki reys — raqamlar ketma-ket', () => {
    const r = buildEttnRows([alloc({ quantity: 10 }), alloc({ quantity: 15 })], settings)
    expect(r.ttnNumbers).toEqual(['15-1', '15-2'])
  })
  it('majburiy maydonlar tekshiruvi', () => {
    const errs = validateAllocations([alloc({ vehicle: { plateNumber: '', driverPinfl: '1' } })])
    expect(errs.some(e => /JShShIR/.test(e))).toBe(true)
    expect(errs.some(e => /davlat raqami/.test(e))).toBe(true)
    expect(validateAllocations([alloc()])).toEqual([])
  })
  it('raqam, sana, masofa', () => {
    expect(normalizePlate('30156UBA')).toBe('30 156 UBA')
    expect(normalizePlate('XYZ')).toBe('XYZ')
    expect(isoDate('19.05.2026')).toBe('2026-05-19')
    expect(oblastDistance('1735', '1726')).toBe(1400)
    expect(oblastDistance('9999', '9999')).toBe(50)
  })
})

describe('invoiceText', () => {
  const text = [
    '19.05.2026 даги 1368-сонли',
    'Ҳисобварақ-фактура',
    '09.05.2026 даги 09/05-1-сонли шартномага',
    'Сотиб олувчи: "NAMUNA QURILISH" MCHJ',
    'Сотиб олувчининг СТИР рақами',
    '301234567',
    '02523002001236011 - Портландцемент CEM II',
    'ГОСТ 31108-2020 тонна 9.230000 679 074.45 6 267 857.14 12.0% 752 142.86 7 020 000.00',
    'Жами 6 267 857.14',
    'Ҳужжат IDси (Rouming.uz) : 0a1b2c3d4e5f60718293a4b5',
  ].join('\n')

  it('sarlavha, xaridor, shartnoma, tovar (nom va qiymat bitta qatorda)', () => {
    const r = parseInvoiceText(text)
    expect(r).toMatchObject({
      invoiceNumber: '1368', invoiceDate: '2026-05-19', buyerTin: '301234567', contractNumber: '09/05-1',
      contractDate: '2026-05-09', quantity: 9.23, totalSum: 7020000, roamingId: '0a1b2c3d4e5f60718293a4b5',
    })
    expect(r.items[0]).toMatchObject({ productMxik: '02523002001236011', unitName: 'тонна', price: 679074.45, vatRate: 12 })
    expect(r.items[0].productName).toBe('Портландцемент CEM II ГОСТ 31108-2020')
  })
  it('xaridor rekvizitlari — sotuvchinikidan ajratiladi, qiymat keyingi qatorda ham', () => {
    const t = [
      'Етказиб берувчи: "SOTUVCHI" MCHJ', 'Х/Р: 11111111111111111111', 'МФО: 11111',
      'Сотиб олувчи: "NAMUNA" MCHJ', 'Манзил: Xiva shahri, Bog`lar 1',
      'Сотиб олувчининг СТИР рақами', '(СТИР):', '301234567',
      'ҚҚС тўловчининг рўйхатдан ўтиш', 'коди:', '326010012345 (гувохнома фаол)',
      'Х/Р: 20208000900123456001', 'МФО: 00873', 'Хавф даражаси: past', '№ Маҳсулот номи',
    ].join('\n')
    expect(parseInvoiceText(t)).toMatchObject({ buyerAccount: '20208000900123456001', buyerMfo: '00873', buyerVatCode: '326010012345' })
    expect(parseInvoiceText(text)).toMatchObject({ buyerAccount: '', buyerMfo: '', buyerVatCode: '' })
  })
  it('qiymat qatori: butun % ham', () => {
    expect(parseRowValues('тонна 1.000000 100.00 100.00 12% 12.00 112.00')).toMatchObject({ quantity: 1, vatRate: 12, totalSum: 112 })
    expect(parseRowValues('matn')).toBeNull()
  })
})
