import { autoSplit, bulkAutoDispatch, isAvailable } from './splitter'
import { detectPackaging, packagingGroups, vehicleFits } from './cargoType'
import { classifyInvoices } from './invoiceDedupe'
import { buildReport } from './ttnReport'
import { normalizePlate, validateAllocations, oblastDistance, isoDate, EttnAllocation } from './ettnRows'
import { buildDidoxRows, validateDidox, unitCodeFor, didoxRegionId, didoxDistrictId, colIndex, DIDOX_HEADER } from './didoxRows'
import soato from './soato.json'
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
    vehicle: { plateNumber: '01a123bc', driverPinfl: '31708931590013', vehicleModel: 'HOWO' },
    quantity: 25, packaging: 'any', address: { oblastCode: '1727', rayonCode: '10', addressText: 'Test ko`chasi, 1' },
    ...over,
  })
  const settings = {
    companyTin: '300000001', loadingOblast: '1718', loadingRayon: '2', loadingAddress: 'Ингичка, 2-уй',
    loadingResponsiblePinfl: '32109966060037', deliveryCostPerKm: 1500,
    unitCodes: { '02523001001000000': '1629438', '02505001001000000': '1500000' },
  }
  const C = (row: (string | number)[], col: string) => row[colIndex(col)]

  it('Didox: 62 ustun, ko\'p tovarli TTN — TTN maydonlari faqat birinchi qatorda, tovar raqami 1, 2', () => {
    const r = buildDidoxRows([alloc()], settings)
    expect(DIDOX_HEADER).toHaveLength(3)
    expect(DIDOX_HEADER[2][colIndex('BB')]).toMatch(/Ед\. изм/)
    expect(r.rows).toHaveLength(2)
    const [a, b] = r.rows
    expect(a).toHaveLength(62)
    expect([C(a, 'A'), C(a, 'B'), C(a, 'C'), C(a, 'D')]).toEqual([1, 2, '15-1', '03.11.2026'])
    expect(C(buildDidoxRows([alloc({ ttnDate: '2026-11-08' })], settings).rows[0], 'D')).toBe('08.11.2026')
    expect([C(a, 'E'), C(a, 'F')]).toEqual(['D-14', '15.01.2026'])
    expect([C(a, 'G'), C(a, 'I'), C(a, 'K'), C(a, 'S')]).toEqual([300000001, 305123456, 305123456, 305123456])
    expect(C(a, 'M')).toBe(300000001) // o'z mashinasi — tashuvchi korxonaning o'zi
    expect([C(a, 'X'), C(a, 'Y'), C(a, 'AE'), C(a, 'AF')]).toEqual(['01 A 123 BC', 'HOWO', 31708931590013, 31708931590013])
    expect([C(a, 'AH'), C(a, 'AI'), C(a, 'AJ'), C(a, 'AM')]).toEqual([18, 6, 'Ингичка, 2', 32109966060037])
    expect([C(a, 'AN'), C(a, 'AO'), C(a, 'AP')]).toEqual([27, 1, 'Test ko`chasi, 1'])
    expect([C(a, 'AX'), C(b, 'AX'), C(b, 'A'), C(b, 'C')]).toEqual([1, 2, '', ''])
    expect([C(a, 'AZ'), C(a, 'BB'), C(a, 'BC'), C(a, 'BE'), C(a, 'BF')]).toEqual(['02523001001000000', 1629438, 20, 1100000, 20])
    expect([C(b, 'BA'), C(b, 'BB'), C(b, 'BC')]).toEqual(['Qum', 1500000, 5])
    expect([C(a, 'BH'), C(a, 'BI'), C(a, 'BJ')]).toEqual([350, 1, 350]) // o'z mashinasi — 1 km narxi 1
  })
  it('tashuvchi: yollangan — mashina egasi, mijoz mashinasi — mijoz; 1 km narxi yollanganga', () => {
    const hired = buildDidoxRows([alloc({ vehicle: { plateNumber: '30156UBA', driverPinfl: '31708931590013', vehicleModel: 'MAZ', ownerType: 'third_party', carrierTin: '301596856', trailerPlate: '308088AA', trailerModel: 'LUCHI' } })], settings).rows[0]
    expect([C(hired, 'M'), C(hired, 'BI'), C(hired, 'AA'), C(hired, 'AB')]).toEqual([301596856, 1500, '30 8088 AA', 'LUCHI'])
    const own = buildDidoxRows([alloc({ vehicle: { plateNumber: '01a123bc', driverPinfl: '31708931590013', vehicleModel: 'X', customerTin: '305123456' } })], settings).rows[0]
    expect(C(own, 'M')).toBe(305123456)
  })
  it('Didox majburiy maydonlari — aniq xato', () => {
    expect(validateDidox([alloc()], settings)).toEqual([])
    const errs = validateDidox([alloc({
      vehicle: { plateNumber: '01a123bc', driverPinfl: '31708931590013', ownerType: 'third_party', trailerPlate: '308088AA' },
      address: { oblastCode: '1703', rayonCode: '17', street: 'A', house: '1' },
    })], { ...settings, companyTin: '', unitCodes: {} })
    for (const re of [/korxona STIR/, /tushirish tumani Didox/, /modeli kiritilmagan/, /tirkama modeli/, /tashuvchi/, /o'lchov birligi kodi/]) expect(errs.some(e => re.test(e))).toBe(true)
    // o'z mashinasi (korxona balansida) — korxona STIR'i yo'q bo'lsa ham "yollangan" xatosi chiqmaydi
    const ownErrs = validateDidox([alloc()], { ...settings, companyTin: '' })
    expect(ownErrs).toEqual(["Sozlamalarda korxona STIR'i kiritilmagan (Didox: yuk jo'natuvchi)"])
    expect(validateDidox([alloc({ vehicle: { plateNumber: '01a123bc', driverPinfl: '31708931590013', vehicleModel: 'X', ownerType: 'third_party', carrierTin: '301596856' } })], settings)).toEqual([])
    expect(unitCodeFor({ productMxik: '02523002001236011', quantity: 1 }, {})).toBe('1775719') // standart tasnif kodi
    expect(unitCodeFor({ productMxik: '02523002001236011', quantity: 1, unitCode: '9' }, {})).toBe('9') // ELEX fakturasidagi ustun
    expect(didoxRegionId('1726')).toBe(26)
    expect(didoxDistrictId('1718', '2')).toBe(6)
  })
  it('SOATO jadvalidagi har tuman Didox ID\'siga moslangan (Qorasuv — Didox\'da yo\'q)', () => {
    const missing: string[] = []
    for (const r of soato as { code: string; districts?: { code: string; name: string }[] }[]) {
      for (const d of r.districts || []) if (didoxDistrictId(r.code, d.code) === null) missing.push(`${r.code}:${d.code} ${d.name}`)
    }
    expect(missing).toEqual(['1703:17 Qorasuv tumani'])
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
    expect(normalizePlate('308088aa')).toBe('30 8088 AA')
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
    expect(parseInvoiceText(t).buyerName).toBe('"NAMUNA" MCHJ')
    // nom ikki qatorda: qo'shtirnoq ichi + keyingi qatorda huquqiy shakl
    expect(parseInvoiceText('Сотиб олувчи: "VABKENT LIDER GROUP"\nMCHJ\nМанзил: Buxoro').buyerName).toBe('"VABKENT LIDER GROUP" MCHJ')
    expect(parseInvoiceText(text)).toMatchObject({ buyerAccount: '', buyerMfo: '', buyerVatCode: '' })
  })
  it("tovar nomi — haqiqiy nom (Маҳсулот номи), MXIK katalog nomi emas; bir necha tovar", () => {
    const t = [
      '19.05.2026 даги 1400-сонли', 'Ҳисобварақ-фактура', 'Хавф даражаси: ПАСТ', '№ Маҳсулот номи', '(хизматлар)',
      'Ўлчов', 'бирлиги Миқдор Нарҳ Етказиб бериш', '1 2 3 4 5 6 7 8 9 10',
      '1', 'Композиционный', 'портландцемент ЦЕМ', 'II/B-K 42,5H в мешках',
      '02523002001236011 - Портландцемент NAMUNA CEMENT ЦЕМ II/B-K', '42,5H ГОСТ 31108-2020',
      'тонна 9.230000 679 074.45 6 267 857.14 12% 752 142.86 7 020 000.00 Олди-сотди',
      '2', 'Портландцемент навалом ЦЕМ I 42,5',
      '02523002001236011 - Портландцемент NAMUNA CEMENT', 'ГОСТ 31108-2020',
      'тонна 5.000000 459 821.43 2 299 107.14 12% 275 892.86 2 575 000.00 Олди-сотди',
      'Жами 8 566 964.28',
    ].join('\n')
    const r = parseInvoiceText(t)
    expect(r.items).toHaveLength(2)
    expect(r.items[0]).toMatchObject({ productName: 'Композиционный портландцемент ЦЕМ II/B-K 42,5H в мешках', packaging: 'bag', quantity: 9.23 })
    expect(r.items[0].catalogName).toBe('Портландцемент NAMUNA CEMENT ЦЕМ II/B-K 42,5H ГОСТ 31108-2020')
    expect(r.items[1]).toMatchObject({ productName: 'Портландцемент навалом ЦЕМ I 42,5', quantity: 5 })
    // haqiqiy nom ustuni bo'lmagan PDF — katalog nomi (avvalgidek)
    expect(parseInvoiceText(text).items[0].productName).toBe('Портландцемент CEM II ГОСТ 31108-2020')
  })
  it('qiymat qatori: butun % ham', () => {
    expect(parseRowValues('тонна 1.000000 100.00 100.00 12% 12.00 112.00')).toMatchObject({ quantity: 1, vatRate: 12, totalSum: 112 })
    expect(parseRowValues('matn')).toBeNull()
  })
})
