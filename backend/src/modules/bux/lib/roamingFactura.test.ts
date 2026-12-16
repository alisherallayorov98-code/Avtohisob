import { parseRoamingFactura, mapRegion } from './roamingFactura'

const sample = {
  facturaId: '0A1B2C3D4E5F60718293A4B5',
  facturaDoc: { facturaNo: '3313', facturaDate: '2026-12-14' },
  contractDoc: { contractNo: '10/08-3', contractDate: '2026-08-10' },
  sellerTin: '300000001',
  buyerTin: '301234567',
  buyer: {
    name: '"NAMUNA QURILISH" MCHJ', address: "Namuna MFY, Mustaqillik ko'chasi, 5-uy",
    region: { name: 'Самарқанд вилояти', regionId: 8 },
    district: { name: 'Каттақўрғон тумани', districtCode: 14, districtId: '1814', regionId: 8 },
    director: 'NAMUNA DIREKTOR', accountant: 'NAMUNA HISOBCHI', mobile: '+998900000000',
    account: '20208000900123456001', bankId: '00873', vatRegCode: '326010012345',
  },
  productList: {
    products: [
      { name: 'Портландцемент ЦЕМ II 42,5Н (қопда)', catalogCode: '02523002001236011', count: '25.000', summa: '650000', deliverySum: '16250000', deliverySumWithVat: '18200000', vatRate: '12', vatSum: '1950000', packageName: 'тонна', packageCode: '1775719' },
      { name: 'Портландцемент навал', catalogCode: '02523002001236004', count: '5.5', summa: '600000', deliverySumWithVat: '3696000', vatRate: '12', vatSum: '396000', packageName: 'тонна' },
    ],
  },
}

describe('roamingFactura', () => {
  it('asosiy maydonlar, tovarlar va jami', () => {
    const r = parseRoamingFactura(sample)!
    expect(r).toMatchObject({
      roamingId: '0a1b2c3d4e5f60718293a4b5', invoiceNumber: '3313', invoiceDate: '2026-12-14', sellerTin: '300000001',
      buyerTin: '301234567', contractNumber: '10/08-3', contractDate: '2026-08-10', quantity: 30.5, totalSum: 21896000,
    })
    expect(r.items).toHaveLength(2)
    expect(r.items[0]).toMatchObject({ productMxik: '02523002001236011', quantity: 25, price: 650000, vatRate: 12, unitName: 'тонна' })
  })
  it("viloyat/tuman nomlari (kirill) SOATO kodiga moslanadi", () => {
    const r = parseRoamingFactura(sample)!
    expect(r.buyerOblastCode).toBe('1718')
    expect(r.buyerRayonCode).toBe('14')
    expect(r.items.map(it => it.unitCode)).toEqual(['1775719', null])
    expect(r.buyerDetails).toEqual({ director: 'NAMUNA DIREKTOR', accountant: 'NAMUNA HISOBCHI', phone: '+998900000000', account: '20208000900123456001', mfo: '00873', vatCode: '326010012345' })
  })
  it("shahar va tuman bir nomda bo'lsa — to'g'risi tanlanadi", () => {
    expect(mapRegion("Samarqand viloyati", "Kattaqo'rg'on shahri")).toEqual({ oblastCode: '1718', rayonCode: '2' })
    expect(mapRegion('Toshkent shahri', 'Chilonzor tumani')).toEqual({ oblastCode: '1726', rayonCode: '3' })
  })
  it('noma\'lum viloyat — null, faktura emas — null', () => {
    expect(mapRegion('Nomalum', 'x')).toEqual({ oblastCode: null, rayonCode: null })
    expect(parseRoamingFactura({ contractDoc: {} })).toBeNull()
    expect(parseRoamingFactura(null)).toBeNull()
  })
  it('PascalCase kalitlar ham o\'qiladi', () => {
    const r = parseRoamingFactura({ FacturaDoc: { FacturaNo: '7', FacturaDate: '14.12.2026' }, BuyerTin: '301234567', ProductList: { Products: [{ Name: 'Sement', Count: 3 }] } })!
    expect(r).toMatchObject({ invoiceNumber: '7', invoiceDate: '2026-12-14', quantity: 3 })
  })
})
